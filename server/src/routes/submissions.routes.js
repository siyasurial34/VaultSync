import { Router } from 'express';
import fs from 'node:fs';
import { body, param } from 'express-validator';
import { Submission } from '../models/Submission.js';
import { Document } from '../models/Document.js';
import { authenticate } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { filePath } from '../middleware/upload.js';
import { HttpError } from '../utils/HttpError.js';
import { record } from '../utils/activity.js';
import { submissionJson } from '../utils/serialize.js';

const router = Router();
router.use(authenticate);

async function load(req) {
  const sub = await Submission.findById(req.params.id).populate('request').populate('user', 'name email');
  if (!sub || !sub.request) throw new HttpError(404, 'Submission not found');
  return sub;
}

// Only the person who CREATED the request may review it (Admin included: seeing progress is not the same as opening files)
function mustBeReviewer(req, sub) {
  if (!sub.request.createdBy.equals(req.user._id)) {
    throw new HttpError(403, 'Only the person who created this request can open or review its submissions');
  }
}

const idRule = validate(param('id').isMongoId());

// POST /api/submissions/:id/withdraw: the owner takes the document back before approval
router.post('/:id/withdraw', idRule, async (req, res) => {
  const sub = await load(req);
  if (!sub.user._id.equals(req.user._id)) throw new HttpError(404, 'Submission not found');
  if (sub.status !== 'Pending') throw new HttpError(409, 'Only a submission that is awaiting review can be withdrawn');
  sub.status = 'Withdrawn';
  sub.history.push({ status: 'Withdrawn', by: req.user.name, at: new Date(), remark: '' });
  await sub.save();
  await record('Submission Withdrawn', sub.docName + ' (' + sub.request.title + ')', req.user.email, { scope: 'org' });
  res.json({ submission: submissionJson(sub) });
});

// POST /api/submissions/:id/review { decision: 'approve' | 'reject', remark }
router.post('/:id/review',
  validate(
    param('id').isMongoId(),
    body('decision').isIn(['approve', 'reject']).withMessage('Decision must be approve or reject'),
    body('remark').optional({ values: 'falsy' }).trim().isLength({ max: 300 }).withMessage('Keep the reason under 300 characters')
  ),
  async (req, res) => {
    const sub = await load(req);
    mustBeReviewer(req, sub);
    if (sub.status !== 'Pending') throw new HttpError(409, 'This submission has already been reviewed or withdrawn');

    const approve = req.body.decision === 'approve';
    const remark = approve ? 'Verified' : String(req.body.remark || '').trim();
    if (!approve && remark.length < 3) {
      throw new HttpError(400, 'A reason is required to reject', { fields: { remark: 'A reason is required to reject' } });
    }
    sub.status = approve ? 'Approved' : 'Rejected';
    sub.remark = remark;
    sub.reviewedBy = req.user.name;
    sub.reviewedAt = new Date();
    sub.history.push({ status: sub.status, by: req.user.name, at: new Date(), remark });
    await sub.save();
    await record(approve ? 'Submission Approved' : 'Submission Rejected',
      sub.docName + ' (' + sub.user.name + ')' + (approve ? '' : ': ' + remark), req.user.email, { scope: 'org', subject: sub.user.email });
    res.json({ submission: submissionJson(sub) });
  });

// GET /api/submissions/:id/download: the reviewer opens the submitted file. The access is recorded for the owner.
router.get('/:id/download', idRule, async (req, res) => {
  const sub = await load(req);
  mustBeReviewer(req, sub);
  if (!['Pending', 'Approved'].includes(sub.status)) throw new HttpError(409, 'This document is no longer available to the reviewer');
  const doc = await Document.findById(sub.doc);
  const file = doc?.versions.find((v) => v.v === sub.docVersion);   // exactly the version that was submitted
  if (!file || !fs.existsSync(filePath(file.file))) throw new HttpError(404, 'The file is missing on the server');
  await record('Reviewer Download', sub.docName, req.user.email, { scope: 'org', subject: sub.user.email });
  res.download(filePath(file.file), sub.docName);
});

export default router;
