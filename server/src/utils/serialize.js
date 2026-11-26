/* Turns database documents into the plain JSON the React app uses.
   Dates become millisecond timestamps, ids become strings, and secrets (password hashes,
   file names on disk) are never included. */
const ms = (d) => (d ? new Date(d).getTime() : null);

export const userJson = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role, org: u.org });

// `d.owner` must be populated with { name, email }
export const docJson = (d) => ({
  id: d.id, name: d.name, type: d.type, size: d.size, folder: d.folder, category: d.category,
  tags: d.tags, favorite: d.favorite, owner: d.owner?.email || '', ownerName: d.owner?.name || 'Former user',
  org: d.org, uploadedAt: ms(d.uploadedAt), accessCount: d.accessCount, currentVersion: d.currentVersion,
  validTill: ms(d.validTill),
  versions: d.versions.map((v) => ({ v: v.v, size: v.size, date: ms(v.date), by: v.by, note: v.note }))
});

// `l.createdBy` must be populated with { name, email }
export const linkJson = (l) => ({
  id: l.id, token: l.token, docId: String(l.doc), docName: l.docName, type: l.type, permission: l.permission,
  hasPassword: Boolean(l.passwordHash), expiry: ms(l.expiry), maxDownloads: l.maxDownloads, downloads: l.downloads,
  createdBy: l.createdBy?.email || '', createdByName: l.createdBy?.name || '', createdAt: ms(l.createdAt),
  active: l.active, status: l.status()
});

export const submissionJson = (s) => (s ? {
  id: s.id, requestId: String(s.request), status: s.status, remark: s.remark, docName: s.docName,
  docVersion: s.docVersion, docSize: s.docSize, docType: s.docType, submittedAt: ms(s.submittedAt),
  reviewedBy: s.reviewedBy, reviewedAt: ms(s.reviewedAt),
  history: s.history.map((h) => ({ status: h.status, by: h.by, at: ms(h.at), remark: h.remark }))
} : null);

// `r.createdBy` must be populated with { name, email }
export const requestJson = (r) => ({
  id: r.id, title: r.title, description: r.description, accept: r.accept, deadline: ms(r.deadline),
  createdBy: r.createdBy?.email || '', createdByName: r.createdBy?.name || 'Former user', org: r.org, createdAt: ms(r.createdAt)
});

export const announcementJson = (a) => ({
  id: a.id, title: a.title, message: a.message, important: a.important, expiresAt: ms(a.expiresAt),
  createdAt: ms(a.createdAt), updatedAt: ms(a.updatedAt), expired: !a.isActive()
});

// 'Pending' | 'Approved' | 'Rejected' | 'Withdrawn' | 'Overdue' | 'Not submitted'
export function statusFor(request, submission) {
  if (submission) return submission.status;
  return Date.now() > new Date(request.deadline).getTime() ? 'Overdue' : 'Not submitted';
}
export const needsAction = (status) => ['Not submitted', 'Overdue', 'Rejected', 'Withdrawn'].includes(status);
