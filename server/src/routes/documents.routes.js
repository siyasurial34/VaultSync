import { Router } from 'express';
import fs from 'node:fs';
import { body } from 'express-validator';
import { Document } from '../models/Document.js';
import { Submission } from '../models/Submission.js';
import { ShareLink } from '../models/ShareLink.js';
import { authenticate } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { uploadMany, uploadOne, discard, filePath } from '../middleware/upload.js';
import { HttpError } from '../utils/HttpError.js';
import { record } from '../utils/activity.js';
import { typeOf } from '../utils/fileType.js';
import { parsePaging, pageOf, escapeRegex } from '../utils/pagination.js';
import { docJson } from '../utils/serialize.js';
import { config, FOLDERS, CATEGORIES } from '../config.js';

/* My Vault. Every query below filters by owner = the logged-in user, so there is NO route
   (for any role, Admin included) that can list or open another person's documents. */
const router = Router();
router.use(authenticate);

const DAY = 86400000;

// Accepts a millisecond timestamp or an ISO date; returns Date, null (empty) or undefined (invalid)
function parseDate(v) {
  if (v === undefined || v === null || v === '') return null;
  const t = typeof v === 'number' || /^\d+$/.test(String(v)) ? Number(v) : Date.parse(v);
  return Number.isNaN(t) ? undefined : new Date(t);
}

async function ownDoc(req) {
  const doc = await Document.findOne({ _id: req.params.id, owner: req.user._id }).populate('owner', 'name email');
  if (!doc) throw new HttpError(404, 'Document not found');
  return doc;
}

// GET /api/documents?q=&type=&category=&folder=&favorite=true&expiring=true&sort=&page=&limit=
router.get('/', async (req, res) => {
  const paging = parsePaging(req.query, 8);
  const { q, type, category, folder, favorite, expiring, sort } = req.query;
  const filter = { owner: req.user._id };
  if (q && String(q).trim()) {
    const rx = new RegExp(escapeRegex(String(q).trim()), 'i');
    filter.$or = [{ name: rx }, { tags: rx }];
  }
  if (type) filter.type = String(type);
  if (category) filter.category = String(category);
  if (folder && folder !== 'All') filter.folder = String(folder);
  if (favorite === 'true') filter.favorite = true;
  if (expiring === 'true') filter.validTill = { $ne: null, $lte: new Date(Date.now() + 30 * DAY) };

  const order = { name: { name: 1 }, size: { size: -1 }, oldest: { uploadedAt: 1 } }[sort] || { uploadedAt: -1 };
  const [docs, total] = await Promise.all([
    Document.find(filter).populate('owner', 'name email').sort(order).skip(paging.skip).limit(paging.limit),
    Document.countDocuments(filter)
  ]);
  res.json(pageOf(docs.map(docJson), total, paging));
});

// POST /api/documents (multipart/form-data: files[], folder, category, tags, validTill)
router.post('/', uploadMany, async (req, res) => {
  const files = req.files || [];
  const skipped = req.skipped || [];
  const fields = {};
  const folder = req.body.folder || FOLDERS[0];
  const category = req.body.category || CATEGORIES[0];
  const validTill = parseDate(req.body.validTill);
  if (!FOLDERS.includes(folder)) fields.folder = 'Choose a valid folder';
  if (!CATEGORIES.includes(category)) fields.category = 'Choose a valid category';
  if (validTill === undefined) fields.validTill = 'Enter a valid date';
  if (!files.length) fields.files = skipped.length ? 'Only PDF, DOCX, PNG, JPG files up to 10 MB are accepted' : 'Choose at least one file';

  const used = await Document.usedBytes(req.user._id);
  if (!Object.keys(fields).length && used + files.reduce((s, f) => s + f.size, 0) > config.quota) {
    fields.files = 'Not enough storage left in your vault';
  }
  if (Object.keys(fields).length) {
    discard(files);
    throw new HttpError(400, 'Please fix the highlighted fields', { fields });
  }

  const tags = String(req.body.tags || '').split(',').map((t) => t.trim()).filter(Boolean).slice(0, 10);
  const created = [];
  for (const f of files) {
    const doc = await Document.create({
      owner: req.user._id, name: f.originalname, type: typeOf(f.originalname), size: f.size,
      folder, category, tags, org: req.user.org, validTill,
      versions: [{ v: 1, size: f.size, note: 'Initial upload', by: req.user.name, file: f.filename }]
    });
    await record('Upload', f.originalname + ' → ' + folder, req.user.email);
    created.push(doc);
  }
  await Document.populate(created, { path: 'owner', select: 'name email' });
  res.status(201).json({ created: created.map(docJson), skipped });
});

// PATCH /api/documents/:id: favorite, folder, category, tags, validity date, rename
router.patch('/:id',
  validate(
    body('favorite').optional().isBoolean().withMessage('favorite must be true or false'),
    body('folder').optional().isIn(FOLDERS).withMessage('Choose a valid folder'),
    body('category').optional().isIn(CATEGORIES).withMessage('Choose a valid category'),
    body('tags').optional().isArray({ max: 10 }).withMessage('Tags must be a list'),
    body('name').optional().trim().isLength({ min: 3, max: 150 }).withMessage('Name must be 3 to 150 characters')
  ),
  async (req, res) => {
    const doc = await ownDoc(req);
    const { favorite, folder, category, tags, name, validTill } = req.body;
    if (favorite !== undefined) doc.favorite = favorite === true || favorite === 'true';
    if (folder) doc.folder = folder;
    if (category) doc.category = category;
    if (Array.isArray(tags)) doc.tags = tags.map((t) => String(t).trim()).filter(Boolean);
    if (name) {
      if (typeOf(name) !== doc.type) throw new HttpError(400, 'Keep the same file type', { fields: { name: 'Keep the same file type' } });
      doc.name = name;
    }
    if (validTill !== undefined) {
      const d = parseDate(validTill);
      if (d === undefined) throw new HttpError(400, 'Enter a valid date', { fields: { validTill: 'Enter a valid date' } });
      doc.validTill = d;
    }
    await doc.save();
    res.json({ document: docJson(doc) });
  });

// DELETE /api/documents/:id
router.delete('/:id', async (req, res) => {
  const doc = await ownDoc(req);
  // An approved submission is a verified record, so its document cannot be deleted
  if (await Submission.exists({ doc: doc._id, status: 'Approved' })) {
    throw new HttpError(409, 'This document is part of an approved submission and cannot be deleted');
  }
  await Submission.updateMany({ doc: doc._id, status: 'Pending' }, {
    $set: { status: 'Withdrawn' },
    $push: { history: { status: 'Withdrawn', by: req.user.name, at: new Date(), remark: 'Document deleted' } }
  });
  await ShareLink.updateMany({ doc: doc._id }, { $set: { active: false } });
  doc.versions.forEach((v) => fs.promises.unlink(filePath(v.file)).catch(() => {}));
  await doc.deleteOne();
  await record('Delete', doc.name, req.user.email);
  res.json({ ok: true });
});

// POST /api/documents/:id/versions (multipart: file, note)
router.post('/:id/versions', uploadOne, async (req, res) => {
  const file = req.file;
  try {
    const doc = await ownDoc(req);
    if (!file) throw new HttpError(400, 'Choose a file first', { fields: { file: 'Choose a file first' } });
    if (typeOf(file.originalname) !== doc.type) {
      throw new HttpError(400, 'New version must be the same file type (' + doc.type.toUpperCase() + ')', { fields: { file: 'Must be the same file type' } });
    }
    const next = Math.max(...doc.versions.map((x) => x.v)) + 1;
    doc.versions.push({ v: next, size: file.size, note: String(req.body.note || '').trim().slice(0, 200) || 'Updated file', by: req.user.name, file: file.filename });
    doc.currentVersion = next;
    doc.size = file.size;
    await doc.save();
    await record('New Version', doc.name + ' → v' + next, req.user.email);
    res.status(201).json({ document: docJson(doc) });
  } catch (err) {
    discard(file ? [file] : []);
    throw err;
  }
});

// POST /api/documents/:id/restore { version }
router.post('/:id/restore', validate(body('version').isInt({ min: 1 }).withMessage('Choose a version')), async (req, res) => {
  const doc = await ownDoc(req);
  const target = doc.versions.find((x) => x.v === Number(req.body.version));
  if (!target) throw new HttpError(404, 'Version not found');
  doc.currentVersion = target.v;
  doc.size = target.size;
  await doc.save();
  await record('Restore Version', doc.name + ' → v' + target.v, req.user.email);
  res.json({ document: docJson(doc) });
});

// GET /api/documents/:id/download?version=: the owner downloads their own file
router.get('/:id/download', async (req, res) => {
  const doc = await ownDoc(req);
  const v = doc.versions.find((x) => x.v === (Number(req.query.version) || doc.currentVersion));
  if (!v || !fs.existsSync(filePath(v.file))) throw new HttpError(404, 'The file is missing on the server');
  doc.accessCount += 1;
  await doc.save();
  await record('Download', doc.name + ' (v' + v.v + ')', req.user.email);
  res.download(filePath(v.file), doc.name);
});

export default router;
