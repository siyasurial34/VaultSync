import { Router } from 'express';
import { body, param } from 'express-validator';
import { DocRequest } from '../models/DocRequest.js';
import { Submission } from '../models/Submission.js';
import { Document } from '../models/Document.js';
import { User } from '../models/User.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { HttpError } from '../utils/HttpError.js';
import { record } from '../utils/activity.js';
import { parsePaging, pageOf, escapeRegex } from '../utils/pagination.js';
import { requestJson, submissionJson, statusFor } from '../utils/serialize.js';
import { FILE_TYPES } from '../config.js';

const router = Router();
router.use(authenticate);

/* Who can see which requests (enforced in the database query itself):
   Admin   -> every request in the organization (progress overview)
   Manager -> only the ones they created
   User    -> only the ones assigned to them */
function scopeFilter(user) {
  const filter = { org: user.org };
  if (user.role === 'Manager') filter.createdBy = user._id;
  if (user.role === 'User') filter.assignees = user._id;
  return filter;
}

// GET /api/requests?q=&page=&limit=
router.get('/', async (req, res) => {
  const isUser = req.user.role === 'User';
  const paging = parsePaging(req.query, 8);
  const filter = scopeFilter(req.user);
  if (req.query.q) filter.title = new RegExp(escapeRegex(String(req.query.q).trim()), 'i');

  const [reqs, total] = await Promise.all([
    DocRequest.find(filter).populate('createdBy', 'name email').sort(isUser ? { deadline: 1 } : { createdAt: -1 }).skip(paging.skip).limit(paging.limit),
    DocRequest.countDocuments(filter)
  ]);
  const subFilter = { request: { $in: reqs.map((r) => r._id) } };
  if (isUser) subFilter.user = req.user._id;
  const subs = await Submission.find(subFilter);

  const items = reqs.map((r) => {
    const mine = subs.filter((s) => s.request.equals(r._id));
    if (isUser) {
      const sub = mine[0] || null;
      return { ...requestJson(r), status: statusFor(r, sub), mySubmission: submissionJson(sub) };
    }
    const count = (st) => mine.filter((s) => s.status === st).length;
    const pending = count('Pending');
    const approved = count('Approved');
    return {
      ...requestJson(r), assigned: r.assignees.length, pending, approved, rejected: count('Rejected'),
      notSubmitted: r.assignees.length - pending - approved, canReview: r.createdBy?.id === req.user.id
    };
  });
  res.json(pageOf(items, total, paging));
});

// POST /api/requests (Admin / Manager)
router.post('/',
  requireRole('Admin', 'Manager'),
  validate(
    body('title').trim().isLength({ min: 3, max: 100 }).withMessage('Enter a title (3 to 100 characters)'),
    body('description').optional({ values: 'falsy' }).trim().isLength({ max: 300 }).withMessage('Keep instructions under 300 characters'),
    body('deadline').custom((v) => {
      if (!Number.isFinite(Number(v)) || Number(v) <= Date.now()) throw new Error('Deadline must be in the future');
      return true;
    }),
    body('accept').isArray({ min: 1 }).withMessage('Choose at least one file type'),
    body('accept.*').isIn(FILE_TYPES).withMessage('Unknown file type'),
    body('assignees').isArray({ min: 1 }).withMessage('Select at least one person'),
    body('assignees.*').isMongoId().withMessage('Invalid person')
  ),
  async (req, res) => {
    const ids = [...new Set(req.body.assignees)];
    const people = await User.find({ _id: { $in: ids }, org: req.user.org, role: 'User' });
    if (people.length !== ids.length) {
      throw new HttpError(400, 'Please fix the highlighted fields', { fields: { assignees: 'You can only assign people from your organization' } });
    }
    const request = await DocRequest.create({
      title: req.body.title, description: req.body.description || undefined, accept: req.body.accept,
      deadline: new Date(Number(req.body.deadline)), createdBy: req.user._id, org: req.user.org, assignees: ids
    });
    await request.populate('createdBy', 'name email');
    await record('Request Created', request.title + ' (' + ids.length + ' people)', req.user.email, { scope: 'org' });
    res.status(201).json({ request: requestJson(request) });
  });

// GET /api/requests/:id (staff): per-person progress. Submitted documents are described only to the person who created the request.
router.get('/:id', requireRole('Admin', 'Manager'), validate(param('id').isMongoId()), async (req, res) => {
  const request = await DocRequest.findOne({ _id: req.params.id, ...scopeFilter(req.user) })
    .populate('createdBy', 'name email').populate('assignees', 'name email');
  if (!request) throw new HttpError(404, 'Request not found');
  const canReview = request.createdBy?.id === req.user.id;     // even Admin cannot open files submitted to someone else's request
  const subs = await Submission.find({ request: request._id });

  const people = request.assignees.map((u) => {
    const sub = subs.find((s) => s.user.equals(u._id)) || null;
    const showDoc = canReview && sub && ['Pending', 'Approved'].includes(sub.status);
    return {
      id: u.id, name: u.name, email: u.email, status: statusFor(request, sub),
      submission: sub ? {
        id: showDoc ? sub.id : null, status: sub.status, remark: sub.remark,
        ...(showDoc ? { docName: sub.docName, docVersion: sub.docVersion, docSize: sub.docSize, submittedAt: sub.submittedAt.getTime() } : {})
      } : null
    };
  });
  res.json({ request: requestJson(request), canReview, people });
});

// POST /api/requests/:id/submissions { docId } (User): submit ONE document of my own vault
router.post('/:id/submissions',
  requireRole('User'),
  validate(param('id').isMongoId(), body('docId').isMongoId().withMessage('Choose a document')),
  async (req, res) => {
    const request = await DocRequest.findOne({ _id: req.params.id, ...scopeFilter(req.user) }).populate('createdBy', 'name');
    if (!request) throw new HttpError(404, 'Request not found');
    const doc = await Document.findOne({ _id: req.body.docId, owner: req.user._id });   // only my own files can be submitted
    if (!doc) throw new HttpError(404, 'Document not found');
    if (!request.accept.includes(doc.type)) {
      throw new HttpError(400, 'This file type is not accepted', { fields: { docId: 'This file type is not accepted for this request' } });
    }

    let sub = await Submission.findOne({ request: request._id, user: req.user._id });
    if (sub && ['Pending', 'Approved'].includes(sub.status)) {
      throw new HttpError(409, 'You already submitted a document to this request');
    }
    sub = sub || new Submission({ request: request._id, user: req.user._id });
    Object.assign(sub, {
      doc: doc._id, docName: doc.name, docVersion: doc.currentVersion, docSize: doc.size, docType: doc.type,
      submittedAt: new Date(), status: 'Pending', remark: '', reviewedBy: null, reviewedAt: null
    });
    sub.history.push({ status: 'Pending', by: req.user.name, at: new Date(), remark: '' });
    await sub.save();
    await record('Document Submitted', doc.name + ' → ' + request.title, req.user.email, { scope: 'org' });
    res.status(201).json({ submission: submissionJson(sub) });
  });

export default router;
