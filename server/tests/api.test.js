import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { app, request, config, mongoose, startDatabase, stopDatabase, loginAs } from './helpers.js';

const DAY = 86400000;
let admin, manager, riya, kabir;

before(async () => {
  await startDatabase();
  [admin, manager, riya, kabir] = await Promise.all(['admin', 'manager', 'riya', 'kabir'].map(loginAs));
});
after(stopDatabase);

describe('Authentication (JWT + bcrypt)', () => {
  it('logs in with correct credentials and returns a token and the user without a password', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'admin@vaultsync.com', password: 'admin123' });
    assert.equal(res.status, 200);
    assert.ok(res.body.token);
    assert.equal(res.body.user.role, 'Admin');
    assert.equal(res.body.user.password, undefined);
  });
  it('gives the same 401 message for a wrong password and an unknown email', async () => {
    const a = await request(app).post('/api/auth/login').send({ email: 'admin@vaultsync.com', password: 'nope' });
    const b = await request(app).post('/api/auth/login').send({ email: 'ghost@vaultsync.com', password: 'nope123' });
    assert.equal(a.status, 401);
    assert.equal(b.status, 401);
    assert.equal(a.body.message, b.body.message);
  });
  it('rejects invalid login input with 400 and field messages', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'not-an-email', password: '' });
    assert.equal(res.status, 400);
    assert.ok(res.body.fields.email && res.body.fields.password);
  });
  it('stores passwords as bcrypt hashes, never plain text', async () => {
    const { User } = await import('../src/models/User.js');
    const u = await User.findOne({ email: 'admin@vaultsync.com' }).select('+password');
    assert.notEqual(u.password, 'admin123');
    assert.match(u.password, /^\$2[aby]\$/);
  });
  it('rejects requests with no token, a forged token, or a token for a deleted user', async () => {
    assert.equal((await request(app).get('/api/auth/me')).status, 401);
    const forged = jwt.sign({ sub: admin.user.id }, 'some-other-secret');
    assert.equal((await request(app).get('/api/auth/me').set('Authorization', 'Bearer ' + forged)).status, 401);
    const ghost = jwt.sign({ sub: '64b64c4f1c9d440000000000' }, config.jwtSecret);
    assert.equal((await request(app).get('/api/auth/me').set('Authorization', 'Bearer ' + ghost)).status, 401);
  });
  it('registers a new account as a plain User and blocks a duplicate email', async () => {
    const body = { name: 'New Person', email: 'New.Person@Example.com', password: 'secret1', org: 'Demo University' };
    const ok = await request(app).post('/api/auth/register').send(body);
    assert.equal(ok.status, 201);
    assert.equal(ok.body.user.role, 'User');
    assert.equal(ok.body.user.email, 'new.person@example.com');
    const dup = await request(app).post('/api/auth/register').send({ ...body, role: 'Admin' });
    assert.equal(dup.status, 409);
    const weak = await request(app).post('/api/auth/register').send({ ...body, email: 'x@y.com', password: '123' });
    assert.equal(weak.status, 400);
  });
  it('ignores a "role" sent at registration (cannot self-promote)', async () => {
    const res = await request(app).post('/api/auth/register').send({ name: 'Sneaky', email: 'sneaky@example.com', password: 'secret1', role: 'Admin' });
    assert.equal(res.body.user.role, 'User');
  });
});

describe('Role-based access control', () => {
  it('only an Admin can list, add, change and remove users', async () => {
    assert.equal((await riya.get('/api/users')).status, 403);
    assert.equal((await manager.post('/api/users').send({ name: 'X Y', email: 'xy@example.com', role: 'User' })).status, 403);
    const add = await admin.post('/api/users').send({ name: 'Temp Person', email: 'temp@example.com', role: 'User' });
    assert.equal(add.status, 201);
    const roleChange = await admin.patch('/api/users/' + add.body.user.id).send({ role: 'Manager' });
    assert.equal(roleChange.body.user.role, 'Manager');
    assert.equal((await admin.delete('/api/users/' + add.body.user.id)).status, 200);
  });
  it('an Admin cannot change or remove their own account', async () => {
    assert.equal((await admin.patch('/api/users/' + admin.user.id).send({ role: 'User' })).status, 400);
    assert.equal((await admin.delete('/api/users/' + admin.user.id)).status, 400);
  });
  it('a new user created by the Admin can log in with the temporary password', async () => {
    await admin.post('/api/users').send({ name: 'Newbie', email: 'newbie@example.com', role: 'User' });
    const res = await request(app).post('/api/auth/login').send({ email: 'newbie@example.com', password: 'welcome123' });
    assert.equal(res.status, 200);
  });
  it('the people directory is for staff only', async () => {
    assert.equal((await riya.get('/api/users/directory')).status, 403);
    const res = await manager.get('/api/users/directory');
    assert.equal(res.status, 200);
    assert.ok(res.body.items.every((u) => u.email));
  });
});

describe('Private vault', () => {
  it('lists only the caller\'s own documents, even for the Admin', async () => {
    const res = await admin.get('/api/documents?limit=50');
    assert.equal(res.status, 200);
    assert.ok(res.body.items.length > 0);
    assert.ok(res.body.items.every((d) => d.owner === 'admin@vaultsync.com'));
  });
  it('the Admin cannot open, change, share or download another person\'s document (looks like 404)', async () => {
    const riyaDoc = (await riya.get('/api/documents?limit=50')).body.items[0];
    assert.equal((await admin.get('/api/documents/' + riyaDoc.id + '/download')).status, 404);
    assert.equal((await admin.patch('/api/documents/' + riyaDoc.id).send({ favorite: true })).status, 404);
    assert.equal((await admin.delete('/api/documents/' + riyaDoc.id)).status, 404);
    const link = await admin.post('/api/links').send({ docId: riyaDoc.id, type: 'Public', permission: 'download', expiry: Date.now() + DAY, maxDownloads: 2 });
    assert.equal(link.status, 404);
  });
  it('supports search, filters and pagination', async () => {
    const q = await riya.get('/api/documents?q=fee');
    assert.deepEqual(q.body.items.map((d) => d.name), ['Fee-Receipt-2026.pdf']);
    const cat = await riya.get('/api/documents?category=Certificate');
    assert.ok(cat.body.items.every((d) => d.category === 'Certificate'));
    const p1 = await riya.get('/api/documents?limit=2&page=1');
    const p2 = await riya.get('/api/documents?limit=2&page=2');
    assert.equal(p1.body.total, 4);
    assert.equal(p1.body.pages, 2);
    assert.equal(p1.body.items.length, 2);
    assert.notEqual(p1.body.items[0].id, p2.body.items[0].id);
    const exp = await riya.get('/api/documents?expiring=true');
    assert.deepEqual(exp.body.items.map((d) => d.name), ['ID-Card-Scan.png']);
  });
  it('treats search text literally (no regex injection)', async () => {
    const res = await riya.get('/api/documents?q=' + encodeURIComponent('.*'));
    assert.equal(res.status, 200);
    assert.equal(res.body.items.length, 0);
  });
});

describe('File upload (Multer), versions and download', () => {
  let doc;
  it('uploads a PDF and skips an unsupported file type', async () => {
    const res = await kabir.post('/api/documents').field('folder', 'Finance').field('category', 'Invoice').field('tags', 'a, b')
      .attach('files', Buffer.from('%PDF-1.4 hello'), 'Receipt.pdf').attach('files', Buffer.from('MZ'), 'virus.exe');
    assert.equal(res.status, 201);
    assert.equal(res.body.created.length, 1);
    assert.deepEqual(res.body.skipped, ['virus.exe']);
    doc = res.body.created[0];
    assert.equal(doc.folder, 'Finance');
    assert.deepEqual(doc.tags, ['a', 'b']);
    assert.equal(doc.versions[0].file, undefined);        // the on-disk name is never exposed
  });
  it('rejects an upload with only unsupported files, or a bad folder, with field errors', async () => {
    const onlyExe = await kabir.post('/api/documents').attach('files', Buffer.from('MZ'), 'virus.exe');
    assert.equal(onlyExe.status, 400);
    assert.ok(onlyExe.body.fields.files);
    const badFolder = await kabir.post('/api/documents').field('folder', 'Secret').attach('files', Buffer.from('x'), 'a.pdf');
    assert.equal(badFolder.status, 400);
    assert.ok(badFolder.body.fields.folder);
  });
  it('rejects files above 10 MB', async () => {
    const big = Buffer.alloc(10 * 1024 * 1024 + 10, 1);
    const res = await kabir.post('/api/documents').attach('files', big, 'big.pdf');
    assert.equal(res.status, 400);
    assert.match(res.body.message, /10 MB/);
  });
  it('downloads the real bytes and counts the access', async () => {
    const res = await kabir.get('/api/documents/' + doc.id + '/download').buffer(true).parse((r, cb) => {
      const chunks = []; r.on('data', (c) => chunks.push(c)); r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.toString(), '%PDF-1.4 hello');
    assert.match(res.headers['content-disposition'], /Receipt\.pdf/);
    const after = (await kabir.get('/api/documents?q=Receipt')).body.items[0];
    assert.equal(after.accessCount, 1);
  });
  it('adds a new version of the same type, refuses another type, and can restore an old version', async () => {
    const wrong = await kabir.post('/api/documents/' + doc.id + '/versions').attach('file', Buffer.from('png'), 'x.png');
    assert.equal(wrong.status, 400);
    const ok = await kabir.post('/api/documents/' + doc.id + '/versions').field('note', 'Fixed typo').attach('file', Buffer.from('%PDF second'), 'Receipt-v2.pdf');
    assert.equal(ok.status, 201);
    assert.equal(ok.body.document.currentVersion, 2);
    assert.equal(ok.body.document.versions.length, 2);
    const restored = await kabir.post('/api/documents/' + doc.id + '/restore').send({ version: 1 });
    assert.equal(restored.body.document.currentVersion, 1);
    assert.equal((await kabir.post('/api/documents/' + doc.id + '/restore').send({ version: 9 })).status, 404);
  });
  it('updates favorite and tags, and validates the folder', async () => {
    const ok = await kabir.patch('/api/documents/' + doc.id).send({ favorite: true, tags: ['x'] });
    assert.equal(ok.body.document.favorite, true);
    assert.deepEqual(ok.body.document.tags, ['x']);
    assert.equal((await kabir.patch('/api/documents/' + doc.id).send({ folder: 'Nope' })).status, 400);
  });
  it('rejects a malformed document id with 400', async () => {
    assert.equal((await kabir.get('/api/documents/not-an-id/download')).status, 400);
  });
  it('deletes a document together with its files', async () => {
    assert.equal((await kabir.delete('/api/documents/' + doc.id)).status, 200);
    assert.equal((await kabir.get('/api/documents/' + doc.id + '/download')).status, 404);
  });
});

describe('Share links (public access rules)', () => {
  let doc, link, privateLink;
  before(async () => {
    doc = (await riya.get('/api/documents?q=Proposal')).body.items[0];
  });

  it('creates a link with a hashed password and never returns the password', async () => {
    const res = await riya.post('/api/links').send({ docId: doc.id, type: 'Public', permission: 'download', expiry: Date.now() + DAY, maxDownloads: 2, password: 'pw12' });
    assert.equal(res.status, 201);
    link = res.body.link;
    assert.equal(link.hasPassword, true);
    assert.equal(link.password, undefined);
    assert.equal(link.passwordHash, undefined);
    assert.equal(link.status, 'active');
  });
  it('validates link input (past expiry, bad limit, bad type)', async () => {
    const res = await riya.post('/api/links').send({ docId: doc.id, type: 'Weird', permission: 'download', expiry: Date.now() - DAY, maxDownloads: 0 });
    assert.equal(res.status, 400);
    assert.ok(res.body.fields.type && res.body.fields.expiry && res.body.fields.maxDownloads);
  });
  it('tells a visitor a password is needed, and refuses a wrong one', async () => {
    const meta = await request(app).get('/api/share/' + link.token);
    assert.equal(meta.body.requiresPassword, true);
    const wrong = await request(app).post('/api/share/' + link.token + '/open').send({ password: 'bad' });
    assert.equal(wrong.status, 403);
    assert.equal(wrong.body.code, 'WRONG_PASSWORD');
  });
  it('opens with the right password and does not leak internal fields', async () => {
    const res = await request(app).post('/api/share/' + link.token + '/open').send({ password: 'pw12' });
    assert.equal(res.status, 200);
    assert.equal(res.body.name, 'Project-Proposal.docx');
    assert.equal(res.body.ownerName, 'Riya User');
    assert.equal(res.body.versions, undefined);
  });
  it('allows exactly maxDownloads downloads, then answers 410', async () => {
    const dl = () => request(app).post('/api/share/' + link.token + '/download').send({ password: 'pw12' });
    assert.equal((await dl()).status, 200);
    assert.equal((await dl()).status, 200);
    const third = await dl();
    assert.equal(third.status, 410);
    assert.equal(third.body.code, 'LINK_EXHAUSTED');
  });
  it('a private link needs a logged-in user', async () => {
    const res = await riya.post('/api/links').send({ docId: doc.id, type: 'Private', permission: 'view', expiry: Date.now() + DAY, maxDownloads: 3 });
    privateLink = res.body.link;
    const anon = await request(app).get('/api/share/' + privateLink.token);
    assert.equal(anon.status, 401);
    assert.equal(anon.body.code, 'LOGIN_REQUIRED');
    const signedIn = await request(app).post('/api/share/' + privateLink.token + '/open').set('Authorization', 'Bearer ' + kabir.token).send({});
    assert.equal(signedIn.status, 200);
  });
  it('a view-only link cannot be downloaded', async () => {
    const res = await request(app).post('/api/share/' + privateLink.token + '/download').set('Authorization', 'Bearer ' + kabir.token).send({});
    assert.equal(res.status, 403);
    assert.equal(res.body.code, 'VIEW_ONLY');
  });
  it('an owner can revoke a link; others cannot', async () => {
    assert.equal((await kabir.patch('/api/links/' + privateLink.id + '/revoke')).status, 404);
    assert.equal((await riya.patch('/api/links/' + privateLink.id + '/revoke')).body.link.status, 'revoked');
    const res = await request(app).post('/api/share/' + privateLink.token + '/open').set('Authorization', 'Bearer ' + kabir.token).send({});
    assert.equal(res.status, 410);
    assert.equal(res.body.code, 'LINK_REVOKED');
  });
  it('seeded expired-style and unknown links behave correctly', async () => {
    const unknown = await request(app).get('/api/share/does-not-exist');
    assert.equal(unknown.status, 404);
    assert.equal(unknown.body.code, 'NOT_FOUND');
    const { ShareLink } = await import('../src/models/ShareLink.js');
    await ShareLink.updateOne({ token: 'demo1234abcd' }, { expiry: new Date(Date.now() - 1000) });
    const expired = await request(app).get('/api/share/demo1234abcd');
    assert.equal(expired.status, 410);
    assert.equal(expired.body.code, 'LINK_EXPIRED');
  });
  it('writes every outcome to the OWNER\'s activity trail (and nobody else sees it)', async () => {
    const mine = (await riya.get('/api/activity?limit=50')).body.items;
    const actions = mine.map((l) => l.action);
    for (const a of ['Share', 'Failed Access', 'Share Access', 'Share Download', 'Revoke Link']) assert.ok(actions.includes(a), 'missing ' + a);
    const kabirView = (await kabir.get('/api/activity?limit=50')).body.items;
    assert.ok(kabirView.every((l) => l.action !== 'Share Download'));
  });
});

describe('Requests, submissions and verification', () => {
  let request1, sub, riyaDoc, kabirDoc;
  before(async () => {
    const dir = (await manager.get('/api/users/directory')).body.items;
    const ids = Object.fromEntries(dir.map((u) => [u.email, u.id]));
    const created = await manager.post('/api/requests').send({
      title: 'Provide Marksheet', description: 'Latest marksheet', deadline: Date.now() + 3 * DAY,
      accept: ['pdf'], assignees: [ids['user@vaultsync.com'], ids['kabir@vaultsync.com']]
    });
    assert.equal(created.status, 201);
    request1 = created.body.request;
    riyaDoc = (await riya.get('/api/documents?q=Semester')).body.items[0];
    kabirDoc = (await kabir.get('/api/documents?q=Address')).body.items[0];
  });

  it('only Admin or Manager can create requests; input is validated', async () => {
    assert.equal((await riya.post('/api/requests').send({})).status, 403);
    const bad = await manager.post('/api/requests').send({ title: 'x', deadline: Date.now() - 1000, accept: [], assignees: [] });
    assert.equal(bad.status, 400);
    assert.ok(bad.body.fields.title && bad.body.fields.deadline && bad.body.fields.accept && bad.body.fields.assignees);
  });
  it('rejects assigning someone outside the staff\'s organization or a non-User', async () => {
    const res = await manager.post('/api/requests').send({
      title: 'Bad assign', deadline: Date.now() + DAY, accept: ['pdf'], assignees: [admin.user.id]
    });
    assert.equal(res.status, 400);
  });
  it('each role sees only its own requests', async () => {
    const titles = async (who) => (await who.get('/api/requests?limit=50')).body.items.map((r) => r.title);
    assert.ok((await titles(admin)).includes('Provide Marksheet'));
    assert.ok((await titles(riya)).includes('Provide Marksheet'));
    const adminOnly = await admin.post('/api/requests').send({
      title: 'Admin private request', deadline: Date.now() + DAY, accept: ['pdf'],
      assignees: [(await manager.get('/api/users/directory')).body.items.find((u) => u.email === 'kabir@vaultsync.com').id]
    });
    assert.equal(adminOnly.status, 201);
    assert.ok(!(await titles(manager)).includes('Admin private request'));       // Manager sees only their own
    assert.ok(!(await titles(riya)).includes('Admin private request'));         // not assigned to Riya
    assert.ok((await titles(kabir)).includes('Admin private request'));
  });
  it('a user submits one of their OWN documents; another person\'s document looks like 404', async () => {
    assert.equal((await riya.post('/api/requests/' + request1.id + '/submissions').send({ docId: kabirDoc.id })).status, 404);
    const ok = await riya.post('/api/requests/' + request1.id + '/submissions').send({ docId: riyaDoc.id });
    assert.equal(ok.status, 201);
    sub = ok.body.submission;
    assert.equal(sub.status, 'Pending');
    assert.equal(sub.docName, 'Semester-5-Result.pdf');
  });
  it('refuses a duplicate submission and a file type the request does not accept', async () => {
    assert.equal((await riya.post('/api/requests/' + request1.id + '/submissions').send({ docId: riyaDoc.id })).status, 409);
    const image = (await riya.get('/api/documents?q=ID-Card')).body.items[0];
    const res = await kabir.post('/api/requests/' + request1.id + '/submissions').send({ docId: image.id });
    assert.equal(res.status, 404);   // not Kabir's document
    const own = await riya.post('/api/requests/' + request1.id + '/submissions').send({ docId: image.id });   // request accepts PDF only
    assert.equal(own.status, 400);
    assert.ok(own.body.fields.docId);
  });
  it('the Admin sees progress but not the submitted document and cannot review or download it', async () => {
    const detail = await admin.get('/api/requests/' + request1.id);
    assert.equal(detail.status, 200);
    assert.equal(detail.body.canReview, false);
    const riyaRow = detail.body.people.find((p) => p.email === 'user@vaultsync.com');
    assert.equal(riyaRow.status, 'Pending');
    assert.equal(riyaRow.submission.docName, undefined);
    assert.equal(riyaRow.submission.id, null);
    assert.equal((await admin.post('/api/submissions/' + sub.id + '/review').send({ decision: 'approve' })).status, 403);
    assert.equal((await admin.get('/api/submissions/' + sub.id + '/download')).status, 403);
  });
  it('the creator sees the document and the download is recorded for the owner', async () => {
    const detail = await manager.get('/api/requests/' + request1.id);
    assert.equal(detail.body.canReview, true);
    assert.equal(detail.body.people.find((p) => p.email === 'user@vaultsync.com').submission.docName, 'Semester-5-Result.pdf');
    const dl = await manager.get('/api/submissions/' + sub.id + '/download');
    assert.equal(dl.status, 200);
    const trail = (await riya.get('/api/activity?limit=50')).body.items.find((l) => l.action === 'Reviewer Download');
    assert.ok(trail);
    assert.equal(trail.user, 'manager@vaultsync.com');
    assert.equal(trail.subject, 'user@vaultsync.com');
  });
  it('a reviewer cannot download a document nobody submitted to them (other users get 403/404)', async () => {
    assert.equal((await riya.get('/api/submissions/' + sub.id + '/download')).status, 403);
    assert.equal((await kabir.get('/api/submissions/' + sub.id + '/download')).status, 403);
  });
  it('rejection needs a reason, then the user can resubmit', async () => {
    assert.equal((await manager.post('/api/submissions/' + sub.id + '/review').send({ decision: 'reject' })).status, 400);
    const rej = await manager.post('/api/submissions/' + sub.id + '/review').send({ decision: 'reject', remark: 'Blurry scan' });
    assert.equal(rej.body.submission.status, 'Rejected');
    assert.equal(rej.body.submission.remark, 'Blurry scan');
    assert.equal((await manager.post('/api/submissions/' + sub.id + '/review').send({ decision: 'approve' })).status, 409);   // already reviewed
    const again = await riya.post('/api/requests/' + request1.id + '/submissions').send({ docId: riyaDoc.id });
    assert.equal(again.status, 201);
    assert.equal(again.body.submission.history.length, 3);       // Pending, Rejected, Pending
    sub = again.body.submission;
  });
  it('the owner can withdraw a pending submission, but only their own', async () => {
    assert.equal((await kabir.post('/api/submissions/' + sub.id + '/withdraw')).status, 404);
    const w = await riya.post('/api/submissions/' + sub.id + '/withdraw');
    assert.equal(w.body.submission.status, 'Withdrawn');
    assert.equal((await riya.post('/api/submissions/' + sub.id + '/withdraw')).status, 409);
    const manDownload = await manager.get('/api/submissions/' + sub.id + '/download');
    assert.equal(manDownload.status, 409);                       // reviewer lost access
    const resub = await riya.post('/api/requests/' + request1.id + '/submissions').send({ docId: riyaDoc.id });
    sub = resub.body.submission;
  });
  it('approval locks the document against deletion', async () => {
    const ok = await manager.post('/api/submissions/' + sub.id + '/review').send({ decision: 'approve' });
    assert.equal(ok.body.submission.status, 'Approved');
    assert.equal(ok.body.submission.reviewedBy, 'Meera Manager');
    const del = await riya.delete('/api/documents/' + riyaDoc.id);
    assert.equal(del.status, 409);
  });
  it('deleting a document withdraws its pending submission and revokes its links', async () => {
    const doc = (await kabir.get('/api/documents?q=Address')).body.items[0];
    const link = (await kabir.post('/api/links').send({ docId: doc.id, type: 'Public', permission: 'view', expiry: Date.now() + DAY, maxDownloads: 1 })).body.link;
    const s = await kabir.post('/api/requests/' + request1.id + '/submissions').send({ docId: doc.id });
    assert.equal(s.status, 201);
    assert.equal((await kabir.delete('/api/documents/' + doc.id)).status, 200);
    const detail = await manager.get('/api/requests/' + request1.id);
    assert.equal(detail.body.people.find((p) => p.email === 'kabir@vaultsync.com').status, 'Withdrawn');
    assert.equal((await request(app).get('/api/share/' + link.token)).status, 410);   // revoked with the document
  });
  it('a User cannot open the staff request detail', async () => {
    assert.equal((await riya.get('/api/requests/' + request1.id)).status, 403);
  });
});

describe('Announcements API contract', () => {
  const valid = { title: 'Campus closed Monday', message: 'The campus is closed on Monday for maintenance.', important: true };
  it('401 without a token', async () => {
    assert.equal((await request(app).get('/api/announcements')).status, 401);
    assert.equal((await request(app).post('/api/announcements').send(valid)).status, 401);
  });
  it('403 for Manager and User on create, update and delete (checked BEFORE validation)', async () => {
    for (const who of [manager, riya]) {
      assert.equal((await who.post('/api/announcements').send(valid)).status, 403);
      assert.equal((await who.post('/api/announcements').send({ title: '' })).status, 403);   // invalid body, still 403 not 400
      assert.equal((await who.put('/api/announcements/64b64c4f1c9d440000000000').send(valid)).status, 403);
      assert.equal((await who.delete('/api/announcements/64b64c4f1c9d440000000000')).status, 403);
    }
  });
  it('400 with a message per field for invalid input', async () => {
    const res = await admin.post('/api/announcements').send({ title: 'ab', message: 'abc', expiresAt: Date.now() - DAY });
    assert.equal(res.status, 400);
    assert.ok(res.body.fields.title && res.body.fields.message && res.body.fields.expiresAt);
    assert.equal((await admin.post('/api/announcements').send({ title: 'x'.repeat(101), message: 'Valid message here' })).status, 400);
  });
  it('Admin creates one; the server sets id, createdAt and ignores fields the caller tries to force', async () => {
    const res = await admin.post('/api/announcements').send({ ...valid, id: 'hack', createdBy: 'someone', createdAt: 1, expiresAt: Date.now() + 2 * DAY });
    assert.equal(res.status, 201);
    const a = res.body.announcement;
    assert.notEqual(a.id, 'hack');
    assert.ok(a.createdAt > Date.now() - 60000);
    assert.equal(a.createdBy, undefined);
    assert.equal(a.important, true);
  });
  it('every role reads the same active announcements, newest first', async () => {
    const lists = await Promise.all([admin, manager, riya].map((w) => w.get('/api/announcements?status=active')));
    for (const l of lists) assert.equal(l.status, 200);
    const titles = lists.map((l) => l.body.items.map((a) => a.title));
    assert.deepEqual(titles[0], titles[1]);
    assert.deepEqual(titles[1], titles[2]);
    assert.equal(titles[0][0], 'Campus closed Monday');
  });
  it('expired announcements are hidden from Manager and User, visible (flagged) to the Admin', async () => {
    const forUser = await riya.get('/api/announcements?status=all');          // a User cannot ask for expired ones
    assert.ok(forUser.body.items.every((a) => !a.expired));
    assert.ok(!forUser.body.items.some((a) => a.title === 'Orientation week schedule'));
    const forAdmin = await admin.get('/api/announcements?status=all&limit=50');
    const old = forAdmin.body.items.find((a) => a.title === 'Orientation week schedule');
    assert.equal(old.expired, true);
    assert.equal(forAdmin.body.counts.expired, 1);
    assert.equal((await admin.get('/api/announcements?status=expired')).body.items.length, 1);
  });
  it('the dashboard gets at most the latest 3 active ones', async () => {
    const res = await riya.get('/api/dashboard');
    assert.equal(res.body.announcements.length, 3);
    assert.ok(res.body.announcements.every((a) => !a.expired));
  });
  it('404 for an unknown id; update and delete work; a past expiry can be set on edit to take it down', async () => {
    assert.equal((await admin.put('/api/announcements/64b64c4f1c9d440000000000').send(valid)).status, 404);
    assert.equal((await admin.delete('/api/announcements/64b64c4f1c9d440000000000')).status, 404);
    const created = (await admin.post('/api/announcements').send({ title: 'Temporary note', message: 'This one will be taken down.' })).body.announcement;
    const down = await admin.put('/api/announcements/' + created.id).send({ title: 'Temporary note', message: 'This one will be taken down.', expiresAt: Date.now() - 1000 });
    assert.equal(down.status, 200);
    assert.equal(down.body.announcement.expired, true);
    assert.ok(!(await riya.get('/api/announcements')).body.items.some((a) => a.id === created.id));
    assert.equal((await admin.delete('/api/announcements/' + created.id)).status, 200);
  });
  it('a forged token with the Admin role is not enough (role is read from the database)', async () => {
    const forged = jwt.sign({ sub: riya.user.id, role: 'Admin' }, config.jwtSecret);
    const res = await request(app).post('/api/announcements').set('Authorization', 'Bearer ' + forged).send(valid);
    assert.equal(res.status, 403);
  });
  it('is recorded in the Admin\'s organization log', async () => {
    const actions = (await admin.get('/api/activity?limit=100')).body.items.map((l) => l.action);
    assert.ok(actions.includes('Announcement Posted') && actions.includes('Announcement Updated') && actions.includes('Announcement Deleted'));
  });
});

describe('Activity privacy, dashboard and error handling', () => {
  it('a User sees only their own trail, never someone else\'s private actions', async () => {
    const items = (await riya.get('/api/activity?limit=100')).body.items;
    assert.ok(items.length > 0);
    assert.ok(items.every((l) => l.user === 'user@vaultsync.com' || l.subject === 'user@vaultsync.com'));
  });
  it('the Admin sees organization events but not other people\'s personal vault actions', async () => {
    const items = (await admin.get('/api/activity?limit=100')).body.items;
    assert.ok(items.some((l) => l.action === 'Login' || l.action === 'Failed Login'));
    assert.ok(!items.some((l) => l.action === 'Upload' && l.user === 'user@vaultsync.com'));
  });
  it('the Manager does not see events done by the Admin', async () => {
    const items = (await manager.get('/api/activity?limit=100')).body.items;
    assert.ok(items.every((l) => l.userRole !== 'Admin' || l.subject === 'manager@vaultsync.com'));
  });
  it('filters activity by action and by text', async () => {
    const byAction = (await riya.get('/api/activity?action=Upload')).body;
    assert.ok(byAction.items.every((l) => l.action === 'Upload'));
    assert.ok(byAction.actions.includes('Upload'));
    const byText = (await riya.get('/api/activity?q=ID-Card')).body.items;
    assert.ok(byText.length > 0 && byText.every((l) => l.detail.includes('ID-Card')));
  });
  it('the dashboard is shaped per role', async () => {
    const u = (await riya.get('/api/dashboard')).body;
    assert.ok('todo' in u.stats && 'expiring' in u.stats && Array.isArray(u.todoList));
    const m = (await manager.get('/api/dashboard')).body;
    assert.ok('myRequests' in m.stats && Array.isArray(m.reviewQueue));
    assert.equal(m.stats.members, null);
    const a = (await admin.get('/api/dashboard')).body;
    assert.ok(a.stats.members >= 4);
    assert.equal(typeof a.storage.used, 'number');
  });
  it('the dashboard storage breakdown comes from a MongoDB aggregation (sum of all versions per folder)', async (t) => {
    // Some MongoDB-compatible servers (FerretDB, used when no real mongod is available) do not support $group after $unwind
    const info = await mongoose.connection.db.admin().command({ buildInfo: 1 });
    if (info.ferretdbVersion) { t.skip('needs real MongoDB or Atlas ($unwind + $group is not supported by FerretDB)'); return; }
    const d = (await riya.get('/api/dashboard')).body;
    const total = d.storage.byFolder.reduce((s, f) => s + f.bytes, 0);
    assert.equal(total, d.storage.used);                                        // the groups add up to the whole
    const academics = d.storage.byFolder.find((f) => f.folder === 'Academics');
    assert.equal(academics.versions, 1);
    const projects = d.storage.byFolder.find((f) => f.folder === 'Projects');
    assert.equal(projects.versions, 2);                                         // Project-Proposal has two versions
    assert.deepEqual(d.storage.byFolder.map((f) => f.bytes), d.storage.byFolder.map((f) => f.bytes).sort((a, b) => b - a));
  });
  it('answers unknown routes with a JSON 404 and broken JSON with 400', async () => {
    const nf = await request(app).get('/api/nothing-here');
    assert.equal(nf.status, 404);
    assert.ok(nf.body.message);
    const bad = await request(app).post('/api/auth/login').set('Content-Type', 'application/json').send('{ bad json');
    assert.equal(bad.status, 400);
  });
  it('sets CORS only for the configured origin', async () => {
    const ok = await request(app).get('/api/health').set('Origin', config.clientOrigin);
    assert.equal(ok.headers['access-control-allow-origin'], config.clientOrigin);
    const other = await request(app).get('/api/health').set('Origin', 'http://evil.example');
    assert.equal(other.headers['access-control-allow-origin'], undefined);
  });
});
