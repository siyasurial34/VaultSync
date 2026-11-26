import { Router } from 'express';
import { ActivityLog } from '../models/ActivityLog.js';
import { User } from '../models/User.js';
import { authenticate } from '../middleware/auth.js';
import { visibleFilter, withNames } from '../utils/activity.js';
import { parsePaging, pageOf, escapeRegex } from '../utils/pagination.js';

const router = Router();
router.use(authenticate);

// GET /api/activity?q=&action=&page=&limit=  (only what the privacy rules allow this person to see)
router.get('/', async (req, res) => {
  const paging = parsePaging(req.query, 15);
  const visible = await visibleFilter(req.user);
  const and = [visible];

  if (req.query.action) and.push({ action: String(req.query.action) });
  if (req.query.q && String(req.query.q).trim()) {
    const rx = new RegExp(escapeRegex(String(req.query.q).trim()), 'i');
    const emails = await User.find({ name: rx }).distinct('email');       // search by a person's name too
    and.push({ $or: [{ user: rx }, { detail: rx }, { user: { $in: emails } }] });
  }
  const filter = { $and: and };

  const [logs, total, actions] = await Promise.all([
    ActivityLog.find(filter).sort({ createdAt: -1 }).skip(paging.skip).limit(paging.limit),
    ActivityLog.countDocuments(filter),
    ActivityLog.distinct('action', visible)
  ]);
  res.json({ ...pageOf(await withNames(logs), total, paging), actions: actions.sort() });
});

export default router;
