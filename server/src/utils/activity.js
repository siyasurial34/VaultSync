import { ActivityLog } from '../models/ActivityLog.js';
import { User } from '../models/User.js';

/* Write one line to the audit trail.
   user    = who did it (email, or 'Guest')
   subject = whose data it concerns (defaults to the user)
   scope   = 'org' (organization-level) or 'personal' (someone's own vault) */
export async function record(action, detail, user, { scope = 'personal', subject } = {}) {
  await ActivityLog.create({ action, detail: detail || '', user, subject: subject || user, scope });
}

/* Who may read which audit lines:
   everyone sees their own actions and anything done to their data;
   Admin also sees organization-level events; Manager sees them except the Admin's own. */
export async function visibleFilter(user) {
  const or = [{ user: user.email }, { subject: user.email }];
  if (user.role === 'Admin') {
    or.push({ scope: 'org' });
  } else if (user.role === 'Manager') {
    const admins = await User.find({ org: user.org, role: 'Admin' }).distinct('email');
    or.push({ scope: 'org', user: { $nin: admins } });
  }
  return { $or: or };
}

// Adds the display name and role of the people mentioned in log lines
export async function withNames(logs) {
  const emails = [...new Set(logs.flatMap((l) => [l.user, l.subject]))];
  const people = await User.find({ email: { $in: emails } }).select('name email role');
  const by = Object.fromEntries(people.map((u) => [u.email, u]));
  return logs.map((l) => ({
    id: l.id, time: l.createdAt.getTime(), user: l.user, userName: by[l.user]?.name || l.user,
    userRole: by[l.user]?.role || 'Guest', subject: l.subject, subjectName: by[l.subject]?.name || l.subject,
    action: l.action, detail: l.detail, scope: l.scope
  }));
}
