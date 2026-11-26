import { Router } from 'express';
import { body, param } from 'express-validator';
import { Announcement, ANNOUNCEMENT_LIMITS as L } from '../models/Announcement.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { HttpError } from '../utils/HttpError.js';
import { record } from '../utils/activity.js';
import { parsePaging, pageOf } from '../utils/pagination.js';
import { announcementJson } from '../utils/serialize.js';

/*  GET    /api/announcements        any logged-in user (non-admins only ever receive active ones)
    POST   /api/announcements        Admin only
    PUT    /api/announcements/:id    Admin only
    DELETE /api/announcements/:id    Admin only
    Order of checks: 401 (not logged in) -> 403 (not Admin) -> 404 (unknown id) -> 400 (invalid input). */
const router = Router();
router.use(authenticate);

const bodyRules = (isCreate) => [
  body('title').trim().isLength({ min: L.titleMin, max: L.titleMax }).withMessage('Title must be ' + L.titleMin + ' to ' + L.titleMax + ' characters'),
  body('message').trim().isLength({ min: L.messageMin, max: L.messageMax }).withMessage('Message must be ' + L.messageMin + ' to ' + L.messageMax + ' characters'),
  body('expiresAt').custom((v) => {
    if (v === undefined || v === null || v === '') return true;       // no expiry
    const t = typeof v === 'number' ? v : Date.parse(v);
    if (Number.isNaN(t)) throw new Error('Enter a valid expiry date');
    // A new announcement cannot start already expired; when editing, a past date is allowed so the Admin can take it down without deleting it
    if (isCreate && t < Date.now()) throw new Error('Expiry date cannot be in the past');
    return true;
  })
];

// Only these fields are read from the request body: id, createdBy and createdAt can never be set by the caller
function fieldsFrom(b) {
  const raw = b.expiresAt;
  return {
    title: b.title, message: b.message, important: b.important === true,
    expiresAt: raw === undefined || raw === null || raw === '' ? null : new Date(typeof raw === 'number' ? raw : Date.parse(raw))
  };
}

// GET /api/announcements?status=all|active|expired&page=&limit=
router.get('/', async (req, res) => {
  const paging = parsePaging(req.query, 10);
  const isAdmin = req.user.role === 'Admin';
  const status = isAdmin ? req.query.status : 'active';           // everyone else: active only, whatever they ask for
  let filter = {};
  if (status === 'active') filter = Announcement.activeFilter();
  if (status === 'expired') filter = { expiresAt: { $ne: null, $lt: new Date() } };

  const [items, total] = await Promise.all([
    Announcement.find(filter).sort({ createdAt: -1 }).skip(paging.skip).limit(paging.limit),
    Announcement.countDocuments(filter)
  ]);
  // Counts for the Admin filter chips
  const counts = isAdmin ? {
    all: await Announcement.countDocuments({}),
    active: await Announcement.countDocuments(Announcement.activeFilter()),
    expired: await Announcement.countDocuments({ expiresAt: { $ne: null, $lt: new Date() } })
  } : undefined;
  res.json({ ...pageOf(items.map(announcementJson), total, paging), counts });
});

router.post('/', requireRole('Admin'), validate(...bodyRules(true)), async (req, res) => {
  const item = await Announcement.create({ ...fieldsFrom(req.body), createdBy: req.user._id });
  await record('Announcement Posted', item.title, req.user.email, { scope: 'org' });
  res.status(201).json({ announcement: announcementJson(item) });
});

async function findOr404(req, _res, next) {
  req.announcement = await Announcement.findById(req.params.id);
  if (!req.announcement) throw new HttpError(404, 'Announcement not found');
  next();
}

router.put('/:id', requireRole('Admin'), validate(param('id').isMongoId()), findOr404, validate(...bodyRules(false)), async (req, res) => {
  Object.assign(req.announcement, fieldsFrom(req.body), { updatedAt: new Date() });
  await req.announcement.save();
  await record('Announcement Updated', req.announcement.title, req.user.email, { scope: 'org' });
  res.json({ announcement: announcementJson(req.announcement) });
});

router.delete('/:id', requireRole('Admin'), validate(param('id').isMongoId()), findOr404, async (req, res) => {
  await req.announcement.deleteOne();
  await record('Announcement Deleted', req.announcement.title, req.user.email, { scope: 'org' });
  res.json({ ok: true });
});

export default router;
