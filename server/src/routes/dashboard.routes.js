import { Router } from 'express';
import { Document } from '../models/Document.js';
import { DocRequest } from '../models/DocRequest.js';
import { Submission } from '../models/Submission.js';
import { Announcement } from '../models/Announcement.js';
import { ActivityLog } from '../models/ActivityLog.js';
import { User } from '../models/User.js';
import { authenticate } from '../middleware/auth.js';
import { visibleFilter, withNames } from '../utils/activity.js';
import { announcementJson, statusFor, needsAction } from '../utils/serialize.js';
import { config } from '../config.js';

const router = Router();
router.use(authenticate);

const DAY = 86400000;

// GET /api/dashboard: everything the dashboard needs in ONE request, computed on the server for this role
router.get('/', async (req, res) => {
  const me = req.user;
  const isStaff = me.role !== 'User';

  // ----- parts every role gets -----
  const [announcements, used, docCount, logs, byFolder] = await Promise.all([
    Announcement.find(Announcement.activeFilter()).sort({ createdAt: -1 }).limit(3),
    Document.usedBytes(me._id),
    Document.countDocuments({ owner: me._id }),
    visibleFilter(me).then((f) => ActivityLog.find(f).sort({ createdAt: -1 }).limit(6)),
    Document.storageByFolder(me._id)
  ]);
  const common = {
    role: me.role,
    announcements: announcements.map(announcementJson),
    storage: { used, quota: config.quota, documents: docCount, byFolder },
    activity: await withNames(logs)
  };

  // ----- member view -----
  if (!isStaff) {
    const reqs = await DocRequest.find({ org: me.org, assignees: me._id }).populate('createdBy', 'name');
    const subs = await Submission.find({ user: me._id, request: { $in: reqs.map((r) => r._id) } });
    const rows = reqs.map((r) => ({ r, st: statusFor(r, subs.find((s) => s.request.equals(r._id))) }));
    const todo = rows.filter((x) => needsAction(x.st)).sort((a, b) => a.r.deadline - b.r.deadline);
    const expiring = await Document.countDocuments({ owner: me._id, validTill: { $ne: null, $lte: new Date(Date.now() + 30 * DAY) } });
    const validity = await Document.find({ owner: me._id, validTill: { $ne: null } }).sort({ validTill: 1 }).limit(5);
    return res.json({
      ...common,
      stats: {
        todo: todo.length, overdue: todo.some((x) => x.st === 'Overdue'),
        awaiting: rows.filter((x) => x.st === 'Pending').length,
        approved: rows.filter((x) => x.st === 'Approved').length, expiring
      },
      todoList: todo.slice(0, 5).map((x) => ({
        id: x.r.id, title: x.r.title, createdByName: x.r.createdBy?.name || 'Former user', deadline: x.r.deadline.getTime(), status: x.st
      })),
      validity: validity.map((d) => ({ id: d.id, name: d.name, validTill: d.validTill.getTime() }))
    });
  }

  // ----- staff view: Admin sees progress of every request, Manager only their own -----
  const filter = { org: me.org };
  if (me.role === 'Manager') filter.createdBy = me._id;
  const reqs = await DocRequest.find(filter).populate('assignees', 'name');
  const subs = await Submission.find({ request: { $in: reqs.map((r) => r._id) } }).populate('user', 'name');
  const mine = reqs.filter((r) => r.createdBy.equals(me._id));
  const mineIds = mine.map((r) => r._id.toString());

  const pendingAll = subs.filter((s) => s.status === 'Pending');
  const pendingMine = pendingAll.filter((s) => mineIds.includes(s.request.toString()));
  const approved = subs.filter((s) => s.status === 'Approved').length;

  // Overdue = deadline passed and the person has nothing under review or approved
  const overdue = [];
  reqs.forEach((r) => {
    if (Date.now() <= r.deadline.getTime()) return;
    r.assignees.forEach((u) => {
      const sub = subs.find((s) => s.request.equals(r._id) && s.user._id.equals(u._id));
      if (needsAction(statusFor(r, sub))) overdue.push({ requestId: r.id, title: r.title, person: u.name, deadline: r.deadline.getTime() });
    });
  });

  res.json({
    ...common,
    stats: {
      members: me.role === 'Admin' ? await User.countDocuments({ org: me.org }) : null,
      myRequests: mine.length,
      awaiting: me.role === 'Admin' ? pendingAll.length : pendingMine.length,
      approved, overdue: overdue.length
    },
    reviewQueue: pendingMine.slice(0, 5).map((s) => ({
      id: s.id, userName: s.user?.name || 'Former user', requestTitle: reqs.find((r) => r._id.equals(s.request))?.title || '',
      submittedAt: s.submittedAt.getTime()
    })),
    overdueList: overdue.slice(0, 5)
  });
});

export default router;
