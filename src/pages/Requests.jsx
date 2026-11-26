import { useReducer, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, downloadFile, qs } from '../api/client.js';
import { useApi } from '../hooks/useApi.js';
import { useAuth } from '../context/AuthContext.jsx';
import { fmtDate, fmtDateTime, fmtSize, daysUntil, endOfDay, toDateInput } from '../lib/format.js';
import Modal from '../components/Modal.jsx';
import { Async, Pagination, Loading } from '../components/Async.jsx';
import { StatusBadge } from '../components/Badges.jsx';
import { useToast } from '../components/Toast.jsx';

/* Requests page.
   User view : see requests assigned to me, submit ONE chosen document, withdraw if not yet approved.
   Staff view: create requests, review submissions (approve / reject with a reason).
   Reviewers only ever see documents that were explicitly submitted to their request (the server enforces it). */

const TYPE_LABEL = { pdf: 'PDF', docx: 'DOCX', image: 'Image' };
const acceptText = (req) => req.accept.map((t) => TYPE_LABEL[t]).join(', ');
const needsAction = (st) => ['Not submitted', 'Overdue', 'Rejected', 'Withdrawn'].indexOf(st) !== -1;

function DeadlineBadge({ req }) {
  const n = daysUntil(req.deadline);
  if (n < 0) return <span className="badge b-bad">Overdue</span>;
  if (n === 0) return <span className="badge b-warn">Due today</span>;
  if (n <= 2) return <span className="badge b-warn">Due in {n}d</span>;
  return <span className="badge">{fmtDate(req.deadline)}</span>;
}

/* =====================  USER VIEW  ===================== */
function SubmitModal({ req, onClose, onDone }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [docId, setDocId] = useState('');
  // My own documents (the server returns only mine); keep the ones of a type this request accepts
  const mine = useApi(() => api.get('/documents' + qs({ limit: 50 })), []);
  const docs = mine.data ? mine.data.items.filter((d) => req.accept.indexOf(d.type) !== -1) : [];
  const chosen = docId || (docs.length ? docs[0].id : '');

  async function onSubmit(e) {
    e.preventDefault();
    if (!chosen) return;
    setBusy(true);
    try {
      await api.post('/requests/' + req.id + '/submissions', { docId: chosen });
      toast('Submitted for review');
      onDone();
    } catch (err) {
      toast((err.fields && Object.values(err.fields)[0]) || err.message, 'error');
      setBusy(false);
    }
  }

  return (
    <Modal title="Submit a document" onClose={onClose}>
      <div style={{ marginBottom: 12 }}>
        <strong>{req.title}</strong>
        <div className="muted small">Accepts: {acceptText(req)} · Requested by {req.createdByName}</div>
      </div>
      {!mine.data ? <Loading /> : docs.length ? (
        <form onSubmit={onSubmit}>
          <div className="field">
            <label htmlFor="subDoc">Choose a document from your vault</label>
            <select id="subDoc" value={chosen} onChange={(e) => setDocId(e.target.value)}>
              {docs.map((d) => <option key={d.id} value={d.id}>{d.name} (v{d.currentVersion}, {fmtSize(d.size)})</option>)}
            </select>
          </div>
          <div className="note" style={{ marginBottom: 0 }}>Only this file is shared with the requester. Your other documents stay private.</div>
          <div className="modal-foot">
            <button type="button" className="btn" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Submitting...' : 'Submit'}</button>
          </div>
        </form>
      ) : (
        <div className="empty">
          You have no document in your vault that matches this request.<br />
          <Link to="/documents?upload=1">Upload one to My Vault</Link>, then come back.
        </div>
      )}
    </Modal>
  );
}

function UserView() {
  const toast = useToast();
  const [page, setPage] = useState(1);
  const [submitReq, setSubmitReq] = useState(null);
  const state = useApi(() => api.get('/requests' + qs({ page, limit: 8 })), [page]);

  async function withdraw(sub) {
    if (!window.confirm('Withdraw this submission? The requester will no longer be able to see the document.')) return;
    try {
      await api.post('/submissions/' + sub.id + '/withdraw');
      toast('Submission withdrawn');
      state.reload();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  return (
    <>
      <div className="note">
        🔒 Your vault stays private. For each request you choose <strong>one document</strong> to submit; only that file
        (that version) becomes visible to the requester, and you can withdraw it before it is approved.
      </div>
      <Async state={state}>
        {(data) => (
          <div className={'card' + (state.loading ? ' is-loading' : '')}>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Request</th><th>Requested by</th><th>Deadline</th><th>Accepts</th><th>My status</th><th>Action</th></tr></thead>
                <tbody>
                  {data.items.map((r) => {
                    const sub = r.mySubmission;
                    const st = r.status;
                    return (
                      <tr key={r.id}>
                        <td><div className="fname">{r.title}</div><div className="muted small">{r.description}</div></td>
                        <td>{r.createdByName}</td>
                        <td><DeadlineBadge req={r} /></td>
                        <td>{acceptText(r)}</td>
                        <td>
                          <StatusBadge status={st} />
                          {sub && sub.status === 'Pending' && <div className="muted small">Submitted: {sub.docName} (v{sub.docVersion})</div>}
                          {sub && sub.status === 'Approved' && <div className="muted small">Approved by {sub.reviewedBy}</div>}
                          {sub && sub.status === 'Rejected' && <div className="muted small">Reason: {sub.remark}</div>}
                        </td>
                        <td className="actions">
                          {needsAction(st) && <button type="button" className="btn btn-sm btn-primary" onClick={() => setSubmitReq(r)}>{st === 'Rejected' ? 'Resubmit' : 'Submit'}</button>}
                          {st === 'Pending' && <button type="button" className="btn btn-sm btn-danger" onClick={() => withdraw(sub)}>Withdraw</button>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {!data.items.length && <div className="empty">No requests have been assigned to you.</div>}
            <Pagination page={data.page} pages={data.pages} total={data.total} onPage={setPage} />
          </div>
        )}
      </Async>
      {submitReq && <SubmitModal req={submitReq} onClose={() => setSubmitReq(null)} onDone={() => { setSubmitReq(null); state.reload(); }} />}
    </>
  );
}

/* =====================  STAFF VIEW  ===================== */

/* useReducer: the create-request form has several related fields, so one reducer describes every way it can change */
const emptyForm = () => ({
  title: '', description: '', deadline: toDateInput(Date.now() + 7 * 86400000),
  accept: { pdf: true, docx: true, image: true }, assignees: []
});
function formReducer(state, action) {
  switch (action.type) {
    case 'field': return { ...state, [action.name]: action.value };
    case 'toggleType': return { ...state, accept: { ...state.accept, [action.name]: action.value } };
    case 'toggleAssignee':
      return { ...state, assignees: state.assignees.indexOf(action.id) === -1 ? state.assignees.concat(action.id) : state.assignees.filter((x) => x !== action.id) };
    case 'setAssignees': return { ...state, assignees: action.ids };
    default: return state;
  }
}

function CreateModal({ onClose, onDone }) {
  const toast = useToast();
  const [form, dispatch] = useReducer(formReducer, undefined, emptyForm);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState({});
  const directory = useApi(() => api.get('/users/directory'), []);
  const members = directory.data ? directory.data.items : [];

  async function onSubmit(e) {
    e.preventDefault();
    const types = Object.keys(form.accept).filter((k) => form.accept[k]);
    // Instant checks in the browser; the server validates again
    const local = {};
    if (form.title.trim().length < 3) local.title = 'Enter a title (at least 3 characters)';
    if (!form.deadline) local.deadline = 'Pick a deadline';
    if (!types.length) local.accept = 'Choose at least one file type';
    if (!form.assignees.length) local.assignees = 'Select at least one person';
    setErrors(local);
    if (Object.keys(local).length) return;

    setBusy(true);
    try {
      await api.post('/requests', {
        title: form.title.trim(), description: form.description.trim(), deadline: endOfDay(form.deadline),
        accept: types, assignees: form.assignees
      });
      toast('Request created');
      onDone();
    } catch (err) {
      if (err.fields) setErrors(err.fields); else toast(err.message, 'error');
      setBusy(false);
    }
  }

  const err = (k) => errors[k] && <div className="field-error">{errors[k]}</div>;
  return (
    <Modal title="New document request" onClose={onClose}>
      <form onSubmit={onSubmit} noValidate>
        <div className="field"><label htmlFor="rqTitle">Title</label>
          <input type="text" id="rqTitle" placeholder="e.g. Submit Fee Receipt 2026" value={form.title}
            onChange={(e) => dispatch({ type: 'field', name: 'title', value: e.target.value })} />{err('title')}</div>
        <div className="field"><label htmlFor="rqDesc">What do you need?</label>
          <input type="text" id="rqDesc" placeholder="Short instructions for the person submitting" value={form.description}
            onChange={(e) => dispatch({ type: 'field', name: 'description', value: e.target.value })} />{err('description')}</div>
        <div className="row">
          <div className="field"><label htmlFor="rqDeadline">Deadline</label>
            <input type="date" id="rqDeadline" min={toDateInput(Date.now())} value={form.deadline}
              onChange={(e) => dispatch({ type: 'field', name: 'deadline', value: e.target.value })} />{err('deadline')}</div>
          <div className="field">
            <label>Accepted file types</label>
            {Object.keys(TYPE_LABEL).map((k) => (
              <label key={k} className="checkline" style={{ display: 'inline-flex', marginRight: 10 }}>
                <input type="checkbox" checked={form.accept[k]} onChange={(e) => dispatch({ type: 'toggleType', name: k, value: e.target.checked })} /> {TYPE_LABEL[k]}
              </label>
            ))}
            {err('accept')}
          </div>
        </div>
        <div className="field">
          <label>Assign to</label>
          <label className="checkline">
            <input type="checkbox" checked={members.length > 0 && form.assignees.length === members.length}
              onChange={(e) => dispatch({ type: 'setAssignees', ids: e.target.checked ? members.map((u) => u.id) : [] })} /> Select all
          </label>
          <div className="assignee-list">
            {!directory.data ? <div className="muted">Loading people...</div> : members.length ? members.map((u) => (
              <label key={u.id} className="checkline" style={{ display: 'flex' }}>
                <input type="checkbox" checked={form.assignees.indexOf(u.id) !== -1} onChange={() => dispatch({ type: 'toggleAssignee', id: u.id })} />
                {u.name} <span className="muted small">{u.email}</span>
              </label>
            )) : <div className="muted">No members to assign yet.</div>}
          </div>
          {err('assignees')}
        </div>
        <div className="modal-foot">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Creating...' : 'Create request'}</button>
        </div>
      </form>
    </Modal>
  );
}

function ReviewModal({ reqId, onClose, onChanged }) {
  const toast = useToast();
  const state = useApi(() => api.get('/requests/' + reqId), [reqId]);

  async function act(kind, sub) {
    try {
      if (kind === 'download') {
        await downloadFile('/submissions/' + sub.id + '/download');
        toast('Download started. This access is recorded.');
        return;
      }
      if (kind === 'approve') {
        await api.post('/submissions/' + sub.id + '/review', { decision: 'approve' });
        toast('Approved');
      } else {
        const reason = (window.prompt('Reason for rejection (the person will see this):') || '').trim();
        if (!reason) { toast('A reason is required to reject', 'error'); return; }
        await api.post('/submissions/' + sub.id + '/review', { decision: 'reject', remark: reason });
        toast('Rejected with reason');
      }
      state.reload();
      onChanged();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  return (
    <Modal title={state.data ? state.data.request.title : 'Request'} onClose={onClose} wide>
      <Async state={state}>
        {({ canReview, people }) => (
          <>
            <div className="muted" style={{ marginBottom: 12 }}>
              {canReview
                ? 'Approve or reject each submission. Every view and download is recorded and visible to the document owner.'
                : 'Progress only. Submitted documents are visible just to the person who created this request.'}
            </div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Person</th><th>Status</th><th>Submitted document</th><th>Actions</th></tr></thead>
                <tbody>
                  {people.map((p) => {
                    const sub = p.submission;
                    const showDoc = Boolean(sub && sub.id);       // the server only sends the document details to the reviewer
                    return (
                      <tr key={p.id}>
                        <td><strong>{p.name}</strong></td>
                        <td><StatusBadge status={p.status} /></td>
                        <td>
                          {showDoc ? (
                            <>
                              <div className="fname">{sub.docName}</div>
                              <div className="muted small">v{sub.docVersion} · {fmtSize(sub.docSize)} · {fmtDateTime(sub.submittedAt)}</div>
                            </>
                          ) : (sub && sub.remark ? <span className="muted small">{sub.remark}</span> : <span className="muted">-</span>)}
                        </td>
                        <td className="actions">
                          {showDoc && <button type="button" className="btn btn-sm" onClick={() => act('download', sub)}>Download</button>}
                          {showDoc && sub.status === 'Pending' && <button type="button" className="btn btn-sm btn-primary" onClick={() => act('approve', sub)}>Approve</button>}
                          {showDoc && sub.status === 'Pending' && <button type="button" className="btn btn-sm btn-danger" onClick={() => act('reject', sub)}>Reject</button>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Async>
    </Modal>
  );
}

function StaffView() {
  const { user } = useAuth();
  const [createOpen, setCreateOpen] = useState(false);
  const [reviewId, setReviewId] = useState(null);
  const [page, setPage] = useState(1);
  const state = useApi(() => api.get('/requests' + qs({ page, limit: 8 })), [page]);

  return (
    <>
      <div className="toolbar">
        <div className="grow muted">
          {user.role === 'Admin'
            ? 'You can see progress on every request. You can open submitted documents only for requests you created.'
            : 'Requests you created. You only see documents people choose to submit to them.'}
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setCreateOpen(true)}>+ New request</button>
      </div>
      <Async state={state}>
        {(data) => (
          <div className={'card' + (state.loading ? ' is-loading' : '')}>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Request</th><th>Created by</th><th>Deadline</th><th>Assigned</th><th>Awaiting review</th><th>Approved</th><th>Not submitted</th><th></th></tr></thead>
                <tbody>
                  {data.items.map((r) => (
                    <tr key={r.id}>
                      <td><div className="fname">{r.title}</div><div className="muted small">Accepts: {acceptText(r)}</div></td>
                      <td>{r.createdByName}</td>
                      <td><DeadlineBadge req={r} /></td>
                      <td>{r.assigned}</td>
                      <td>{r.pending ? <span className="badge b-warn">{r.pending}</span> : '0'}</td>
                      <td>{r.approved}</td>
                      <td>{r.notSubmitted}</td>
                      <td className="actions"><button type="button" className="btn btn-sm" onClick={() => setReviewId(r.id)}>{r.canReview ? 'Review' : 'View progress'}</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!data.items.length && <div className="empty">No requests yet. Create one to start collecting documents.</div>}
            <Pagination page={data.page} pages={data.pages} total={data.total} onPage={setPage} />
          </div>
        )}
      </Async>
      {createOpen && <CreateModal onClose={() => setCreateOpen(false)} onDone={() => { setCreateOpen(false); state.reload(); }} />}
      {reviewId && <ReviewModal reqId={reviewId} onClose={() => setReviewId(null)} onChanged={state.reload} />}
    </>
  );
}

export default function Requests() {
  const { user } = useAuth();
  return user.role === 'User' ? <UserView /> : <StaffView />;
}
