import { Router } from 'express';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { body, param } from 'express-validator';
import { ShareLink } from '../models/ShareLink.js';
import { Document } from '../models/Document.js';
import { authenticate } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { HttpError } from '../utils/HttpError.js';
import { record } from '../utils/activity.js';
import { parsePaging, pageOf } from '../utils/pagination.js';
import { linkJson } from '../utils/serialize.js';

/* Links I created from my own vault. Visitors use the public /api/share routes instead. */
const router = Router();
router.use(authenticate);

// GET /api/links?page=&limit=
router.get('/', async (req, res) => {
  const paging = parsePaging(req.query, 10);
  const filter = { createdBy: req.user._id };
  const [links, total] = await Promise.all([
    ShareLink.find(filter).populate('createdBy', 'name email').sort({ createdAt: -1 }).skip(paging.skip).limit(paging.limit),
    ShareLink.countDocuments(filter)
  ]);
  res.json(pageOf(links.map(linkJson), total, paging));
});

// POST /api/links
router.post('/',
  validate(
    body('docId').isMongoId().withMessage('Choose a document'),
    body('type').isIn(['Public', 'Private']).withMessage('Type must be Public or Private'),
    body('permission').isIn(['view', 'download']).withMessage('Permission must be view or download'),
    body('expiry').custom((v) => {
      const t = Number(v);
      if (!Number.isFinite(t) || t <= Date.now()) throw new Error('Expiry must be a future date');
      return true;
    }),
    body('maxDownloads').isInt({ min: 1, max: 100 }).withMessage('Download limit must be 1 to 100'),
    body('password').optional({ values: 'falsy' }).isString().isLength({ max: 100 }).withMessage('Password is too long')
  ),
  async (req, res) => {
    // Only the owner can share a document: someone else's id looks exactly like a missing one
    const doc = await Document.findOne({ _id: req.body.docId, owner: req.user._id });
    if (!doc) throw new HttpError(404, 'Document not found');
    const link = await ShareLink.create({
      token: crypto.randomBytes(9).toString('base64url'),           // unguessable link code
      doc: doc._id, docName: doc.name, createdBy: req.user._id,
      type: req.body.type, permission: req.body.permission,
      passwordHash: req.body.password ? await bcrypt.hash(req.body.password, 10) : '',
      expiry: new Date(Number(req.body.expiry)), maxDownloads: Number(req.body.maxDownloads)
    });
    await link.populate('createdBy', 'name email');
    await record('Share', 'Created ' + link.type.toLowerCase() + ' link for ' + doc.name, req.user.email);
    res.status(201).json({ link: linkJson(link) });
  });

// PATCH /api/links/:id/revoke
router.patch('/:id/revoke', validate(param('id').isMongoId()), async (req, res) => {
  const link = await ShareLink.findOne({ _id: req.params.id, createdBy: req.user._id }).populate('createdBy', 'name email');
  if (!link) throw new HttpError(404, 'Link not found');
  link.active = false;
  await link.save();
  await record('Revoke Link', link.docName, req.user.email);
  res.json({ link: linkJson(link) });
});

export default router;
