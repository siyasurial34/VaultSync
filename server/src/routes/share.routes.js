import { Router } from 'express';
import fs from 'node:fs';
import bcrypt from 'bcryptjs';
import { ShareLink } from '../models/ShareLink.js';
import { Document } from '../models/Document.js';
import { optionalAuth } from '../middleware/auth.js';
import { filePath } from '../middleware/upload.js';
import { HttpError } from '../utils/HttpError.js';
import { record } from '../utils/activity.js';

/* PUBLIC routes used by the share page (#/share/TOKEN). The visitor may or may not be logged in.
   Every check runs here on the server, and every outcome is written to the OWNER's audit trail. */
const router = Router();
router.use(optionalAuth);

const BLOCKED = {
  expired: 'This link has expired.',
  exhausted: 'The download limit for this link has been reached.',
  revoked: 'This link was revoked by its owner.'
};

async function loadLink(token) {
  const link = await ShareLink.findOne({ token }).populate('createdBy', 'name email');
  if (!link) throw new HttpError(404, 'This link does not exist or has been removed.', { code: 'NOT_FOUND' });
  return link;
}

// Checks in order: link status -> private link needs login -> password -> document still exists
async function checkAccess(req, link, { password, needPassword }) {
  const who = req.user ? req.user.email : 'Guest';
  const owner = link.createdBy?.email || who;
  const fail = async (detail, status, message, code) => {
    await record('Failed Access', detail, who, { subject: owner });
    throw new HttpError(status, message, { code });
  };

  const st = link.status();
  if (st !== 'active') await fail('Blocked (' + st + '): ' + link.docName, 410, BLOCKED[st], 'LINK_' + st.toUpperCase());
  if (link.type === 'Private' && !req.user) {
    await fail('Private link opened without login: ' + link.docName, 401, 'Only signed-in VaultSync users can open this link.', 'LOGIN_REQUIRED');
  }
  if (needPassword && link.passwordHash && !(await bcrypt.compare(String(password || ''), link.passwordHash))) {
    await fail('Wrong password for ' + link.docName, 403, 'Incorrect password.', 'WRONG_PASSWORD');
  }
  const doc = await Document.findById(link.doc).populate('owner', 'name');
  if (!doc) throw new HttpError(404, 'The shared document no longer exists.', { code: 'NO_DOC' });
  return { who, owner, doc };
}

// GET /api/share/:token: first look at a link (does it work? is a password needed?)
router.get('/:token', async (req, res) => {
  const link = await loadLink(req.params.token);
  await checkAccess(req, link, { needPassword: false });
  res.json({ requiresPassword: Boolean(link.passwordHash) });
});

// POST /api/share/:token/open { password }: unlock and see the document details
router.post('/:token/open', async (req, res) => {
  const link = await loadLink(req.params.token);
  const { who, owner, doc } = await checkAccess(req, link, { password: req.body.password, needPassword: true });
  await record('Share Access', 'Opened ' + link.docName, who, { subject: owner });
  res.json({
    name: doc.name, type: doc.type, size: doc.size, ownerName: doc.owner?.name || 'Former user',
    permission: link.permission, expiry: link.expiry.getTime(), maxDownloads: link.maxDownloads,
    downloads: link.downloads
  });
});

// POST /api/share/:token/download { password }: re-checks everything, counts the download, sends the file
router.post('/:token/download', async (req, res) => {
  const link = await loadLink(req.params.token);
  const { who, owner, doc } = await checkAccess(req, link, { password: req.body.password, needPassword: true });
  if (link.permission !== 'download') throw new HttpError(403, 'Download is disabled for this link', { code: 'VIEW_ONLY' });

  const file = doc.versions.find((v) => v.v === doc.currentVersion);
  if (!file || !fs.existsSync(filePath(file.file))) throw new HttpError(404, 'The file is missing on the server');

  // Atomic update: the counter only goes up if the limit has not been reached (two people cannot both take the last download)
  const updated = await ShareLink.findOneAndUpdate({ _id: link._id, downloads: { $lt: link.maxDownloads } }, { $inc: { downloads: 1 } });
  if (!updated) throw new HttpError(410, BLOCKED.exhausted, { code: 'LINK_EXHAUSTED' });
  await Document.updateOne({ _id: doc._id }, { $inc: { accessCount: 1 } });
  await record('Share Download', doc.name + ' via link', who, { subject: owner });
  res.download(filePath(file.file), doc.name);
});

export default router;
