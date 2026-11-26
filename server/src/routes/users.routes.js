import { Router } from 'express';
import { body, param } from 'express-validator';
import { User } from '../models/User.js';
import { DocRequest } from '../models/DocRequest.js';
import { Submission } from '../models/Submission.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { HttpError } from '../utils/HttpError.js';
import { record } from '../utils/activity.js';
import { parsePaging, pageOf, escapeRegex } from '../utils/pagination.js';
import { userJson, statusFor, needsAction } from '../utils/serialize.js';
import { ROLES } from '../config.js';

const router = Router();
router.use(authenticate);

// GET /api/users/directory: names for the "assign request to" list (Admin and Manager)
router.get('/directory', requireRole('Admin', 'Manager'), async (req, res) => {
  const people = await User.find({ org: req.user.org, role: 'User' }).sort({ name: 1 });
  res.json({ items: people.map((u) => ({ id: u.id, name: u.name, email: u.email })) });
});

// Everything below is Admin only
router.use(requireRole('Admin'));

// GET /api/users?q=&page=&limit=
router.get('/', async (req, res) => {
  const paging = parsePaging(req.query, 10);
  const filter = { org: req.user.org };
  if (req.query.q) {
    const rx = new RegExp(escapeRegex(String(req.query.q).trim()), 'i');
    filter.$or = [{ name: rx }, { email: rx }];
  }
  const [users, total] = await Promise.all([
    User.find(filter).sort({ createdAt: 1 }).skip(paging.skip).limit(paging.limit),
    User.countDocuments(filter)
  ]);

  // "Open requests" per person = assigned requests that still need their action
  const ids = users.map((u) => u._id);
  const reqs = await DocRequest.find({ org: req.user.org, assignees: { $in: ids } });
  const subs = await Submission.find({ request: { $in: reqs.map((r) => r._id) }, user: { $in: ids } });
  const items = users.map((u) => {
    const open = reqs.filter((r) => r.assignees.some((a) => a.equals(u._id))).filter((r) => {
      const sub = subs.find((s) => s.request.equals(r._id) && s.user.equals(u._id));
      return needsAction(statusFor(r, sub));
    }).length;
    return { ...userJson(u), openRequests: open };
  });
  res.json(pageOf(items, total, paging));
});

// POST /api/users: the Admin adds a person with a temporary password
router.post('/',
  validate(
    body('name').trim().isLength({ min: 2, max: 60 }).withMessage('Enter the user\'s name'),
    body('email').trim().toLowerCase().isEmail().withMessage('Enter a valid email'),
    body('role').isIn(ROLES).withMessage('Role must be Admin, Manager or User')
  ),
  async (req, res) => {
    const { name, email, role } = req.body;
    if (await User.exists({ email })) {
      throw new HttpError(409, 'That email is already registered', { fields: { email: 'That email is already registered' } });
    }
    const user = await User.create({ name, email, role, org: req.user.org, password: 'welcome123' });
    await record('User Added', name + ' as ' + role, req.user.email, { scope: 'org' });
    res.status(201).json({ user: userJson(user) });
  });

// PATCH /api/users/:id: change a role
router.patch('/:id',
  validate(param('id').isMongoId(), body('role').isIn(ROLES).withMessage('Role must be Admin, Manager or User')),
  async (req, res) => {
    const user = await User.findOne({ _id: req.params.id, org: req.user.org });
    if (!user) throw new HttpError(404, 'User not found');
    if (user.id === req.user.id) throw new HttpError(400, 'You cannot change your own role');
    user.role = req.body.role;
    await user.save();
    await record('Role Changed', user.name + ' is now ' + user.role, req.user.email, { scope: 'org' });
    res.json({ user: userJson(user) });
  });

// DELETE /api/users/:id: their documents stay in the system (nothing of theirs is shown to anyone)
router.delete('/:id', validate(param('id').isMongoId()), async (req, res) => {
  const user = await User.findOne({ _id: req.params.id, org: req.user.org });
  if (!user) throw new HttpError(404, 'User not found');
  if (user.id === req.user.id) throw new HttpError(400, 'You cannot remove your own account');
  await user.deleteOne();
  await record('User Removed', user.name, req.user.email, { scope: 'org' });
  res.json({ ok: true });
});

export default router;
