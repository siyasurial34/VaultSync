import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { config } from './config.js';
import { User } from './models/User.js';
import { Document } from './models/Document.js';
import { ShareLink } from './models/ShareLink.js';
import { DocRequest } from './models/DocRequest.js';
import { Submission } from './models/Submission.js';
import { Announcement } from './models/Announcement.js';
import { ActivityLog } from './models/ActivityLog.js';

/* Fills an EMPTY database with the demo data (same people, documents, requests and announcements
   as the front-end prototype). Run with:  npm run seed
   WARNING: it deletes the existing data first. */
const DAY = 86400000;
const KB = 1024;

export async function seedDatabase() {
  const now = Date.now();
  const ago = (d) => new Date(now - d * DAY);
  const ahead = (d) => new Date(now + d * DAY);
  const org = 'Demo University';

  await Promise.all([User, Document, ShareLink, DocRequest, Submission, Announcement, ActivityLog].map((M) => M.deleteMany({})));
  fs.mkdirSync(config.uploadDir, { recursive: true });

  // create() runs the password-hashing hook for each user
  const [admin, manager, riya, kabir] = await User.create([
    { name: 'Aarav Admin', email: 'admin@vaultsync.com', password: 'admin123', role: 'Admin', org },
    { name: 'Meera Manager', email: 'manager@vaultsync.com', password: 'manager123', role: 'Manager', org },
    { name: 'Riya User', email: 'user@vaultsync.com', password: 'user123', role: 'User', org },
    { name: 'Kabir User', email: 'kabir@vaultsync.com', password: 'user123', role: 'User', org }
  ]);

  // Placeholder files so that downloads work in the demo
  const stored = (name, note) => {
    const file = crypto.randomUUID() + path.extname(name);
    fs.writeFileSync(path.join(config.uploadDir, file), 'VaultSync demo file\nName: ' + name + '\n' + note + '\n');
    return file;
  };
  const ver = (user, name, v, sizeKB, daysAgo, note) => ({ v, size: sizeKB * KB, date: ago(daysAgo), by: user.name, note, file: stored(name, 'Version ' + v) });
  const doc = (user, name, type, sizeKB, folder, category, tags, daysAgo, access, versions, current, validDays) => ({
    owner: user._id, name, type, size: sizeKB * KB, folder, category, tags, org, uploadedAt: ago(daysAgo),
    accessCount: access, versions, currentVersion: current, validTill: validDays === undefined ? null : ahead(validDays)
  });

  const [, d2, d3, , , d7] = await Document.create([
    doc(riya, 'Semester-5-Result.pdf', 'pdf', 820, 'Academics', 'Report', ['result', 'semester'], 12, 14, [ver(riya, 'Semester-5-Result.pdf', 1, 820, 12, 'Initial upload')], 1),
    doc(riya, 'Project-Proposal.docx', 'docx', 340, 'Projects', 'Report', ['proposal', 'project'], 20, 9,
      [ver(riya, 'Project-Proposal.docx', 1, 280, 20, 'First draft'), ver(riya, 'Project-Proposal.docx', 2, 340, 6, 'Added budget section')], 2),
    doc(riya, 'Fee-Receipt-2026.pdf', 'pdf', 150, 'Finance', 'Invoice', ['fee', 'receipt'], 9, 6, [ver(riya, 'Fee-Receipt-2026.pdf', 1, 150, 9, 'Initial upload')], 1),
    doc(riya, 'ID-Card-Scan.png', 'image', 1400, 'General', 'Certificate', ['id', 'scan'], 3, 3, [ver(riya, 'ID-Card-Scan.png', 1, 1400, 3, 'Initial upload')], 1, 18),
    doc(admin, 'Org-Policy-2026.docx', 'docx', 520, 'HR', 'Notes', ['policy'], 30, 11,
      [ver(admin, 'Org-Policy-2026.docx', 1, 470, 30, 'Initial upload'), ver(admin, 'Org-Policy-2026.docx', 2, 520, 10, 'Updated leave policy')], 2),
    doc(kabir, 'Bonafide-Certificate.pdf', 'pdf', 240, 'Academics', 'Certificate', ['bonafide'], 18, 2, [ver(kabir, 'Bonafide-Certificate.pdf', 1, 240, 18, 'Initial upload')], 1, 200),
    doc(kabir, 'Address-Proof.pdf', 'pdf', 310, 'General', 'Other', ['address'], 25, 1, [ver(kabir, 'Address-Proof.pdf', 1, 310, 25, 'Initial upload')], 1, 25),
    doc(manager, 'Meeting-Notes.docx', 'docx', 90, 'Projects', 'Notes', ['meeting'], 5, 2, [ver(manager, 'Meeting-Notes.docx', 1, 90, 5, 'Initial upload')], 1)
  ]);

  await ShareLink.create([
    { token: 'demo1234abcd', doc: d2._id, docName: d2.name, createdBy: riya._id, type: 'Public', permission: 'download',
      expiry: ahead(5), maxDownloads: 5, downloads: 1, createdAt: ago(2) },
    { token: 'secure5678xy', doc: d3._id, docName: d3.name, createdBy: riya._id, type: 'Public', permission: 'download',
      passwordHash: await bcrypt.hash('vault123', 10), expiry: ahead(3), maxDownloads: 3, downloads: 0, createdAt: ago(1) }
  ]);

  const [r1, r2] = await DocRequest.create([
    { title: 'Submit Fee Receipt 2026', description: 'Upload your paid fee receipt for the current semester.', accept: ['pdf', 'image'],
      deadline: ahead(4), createdBy: manager._id, org, createdAt: ago(3), assignees: [riya._id, kabir._id] },
    { title: 'Bonafide Certificate for Internship Records', description: 'Submit your latest bonafide certificate (PDF only).', accept: ['pdf'],
      deadline: ahead(10), createdBy: admin._id, org, createdAt: ago(4), assignees: [riya._id, kabir._id] },
    { title: 'Address Proof Verification', description: 'Submit a recent address proof for the records update.', accept: ['pdf', 'image'],
      deadline: ago(1), createdBy: manager._id, org, createdAt: ago(8), assignees: [kabir._id] }
  ]);

  await Submission.create([
    { request: r1._id, user: riya._id, doc: d3._id, docName: d3.name, docVersion: 1, docSize: 150 * KB, docType: 'pdf', submittedAt: ago(1),
      status: 'Pending', history: [{ status: 'Pending', by: riya.name, at: ago(1), remark: '' }] },
    { request: r2._id, user: kabir._id, doc: d7._id, docName: d7.name, docVersion: 1, docSize: 240 * KB, docType: 'pdf', submittedAt: ago(3),
      status: 'Approved', remark: 'Verified', reviewedBy: admin.name, reviewedAt: ago(2),
      history: [{ status: 'Pending', by: kabir.name, at: ago(3), remark: '' }, { status: 'Approved', by: admin.name, at: ago(2), remark: 'Verified' }] }
  ]);

  const log = (action, detail, user, hoursAgo, scope, subject) =>
    ({ action, detail, user: user.email, subject: (subject || user).email, scope, createdAt: new Date(now - hoursAgo * 3600000) });
  await ActivityLog.create([
    log('Document Submitted', 'Fee-Receipt-2026.pdf → Submit Fee Receipt 2026', riya, 24, 'org'),
    log('Failed Login', 'Attempt for user@vaultsync.com', riya, 30, 'org'),
    log('Submission Approved', 'Bonafide-Certificate.pdf (Kabir User)', admin, 48, 'org', kabir),
    log('Reviewer Download', 'Bonafide-Certificate.pdf', admin, 49, 'org', kabir),
    log('Document Submitted', 'Bonafide-Certificate.pdf → Bonafide Certificate for Internship Records', kabir, 72, 'org'),
    log('Request Created', 'Submit Fee Receipt 2026', manager, 72, 'org'),
    log('New Version', 'Project-Proposal.docx → v2', riya, 144, 'personal'),
    log('Upload', 'ID-Card-Scan.png → General', riya, 72, 'personal')
  ]);

  const ann = (title, message, important, createdDaysAgo, expiresInDays) => ({
    title, message, important, createdBy: admin._id, createdAt: ago(createdDaysAgo), updatedAt: ago(createdDaysAgo),
    expiresAt: expiresInDays === null ? null : ahead(expiresInDays)
  });
  await Announcement.create([
    ann('Fee receipt submission deadline', 'All students must submit their 2026 fee receipt through the Requests page before the deadline. Submissions after the deadline are marked overdue and need manual approval.', true, 1, 6),
    ann('Scheduled maintenance this Saturday', 'VaultSync will be unavailable on Saturday between 2:00 AM and 4:00 AM for routine maintenance. Please finish any uploads before then.', false, 2, 4),
    ann('Keep your documents up to date', 'IDs and certificates now show validity dates. Add a "valid till" date when you upload a document and VaultSync will warn you on your dashboard before it expires.', false, 5, null),
    ann('Welcome to VaultSync', 'Your vault is private: only you can open your documents. Staff see a file only when you submit it to a request, and every access is recorded in your Activity & Access page.', false, 10, null),
    ann('Orientation week schedule', 'Orientation sessions run Monday to Friday in the main auditorium. Bring your ID card. Timetable details were shared by the department.', false, 20, -3)
  ]);
}

// Run directly with "npm run seed"
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await mongoose.connect(config.mongoUri);
  await seedDatabase();
  console.log('Demo data loaded into ' + config.mongoUri);
  await mongoose.disconnect();
}
