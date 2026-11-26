import { useState } from 'react';
import { api, qs } from '../api/client.js';
import { useApi, useDebounce } from '../hooks/useApi.js';
import { useAuth } from '../context/AuthContext.jsx';
import { fmtDateTime } from '../lib/format.js';
import { Async, Pagination } from '../components/Async.jsx';

/* Activity & Access: audit trail of uploads, submissions, reviews, sharing, logins, announcements and failed attempts.
   The server decides which lines each role may see; search, filter and paging are done by the database. */

function badgeClass(action) {
  if (action.indexOf('Failed') === 0 || action === 'Submission Rejected' || action === 'Announcement Deleted') return 'b-bad';
  if (['Upload', 'New Version', 'Submission Approved', 'Document Submitted', 'Announcement Posted'].indexOf(action) !== -1) return 'b-ok';
  if (action.indexOf('Share') === 0 || ['Revoke Link', 'Reviewer Download', 'Submission Withdrawn', 'Announcement Updated'].indexOf(action) !== -1) return 'b-warn';
  return '';
}

export default function Activity() {
  const { user } = useAuth();
  const [q, setQ] = useState('');
  const [action, setAction] = useState('');
  const [page, setPage] = useState(1);
  const search = useDebounce(q.trim(), 300);
  const state = useApi(() => api.get('/activity' + qs({ q: search, action, page, limit: 15 })), [search, action, page]);

  const note = user.role === 'Admin'
    ? 'You see organization events (logins, failed logins, requests, reviews, announcements, user changes) plus everything about your own vault. Other people\'s private vault actions are never shown to you.'
    : user.role === 'Manager'
      ? 'You see request and review events for your team, plus everything about your own vault. Other people\'s private vault actions are not shown.'
      : 'This is your personal trail: what you did, and who accessed your documents (reviewers or people using your share links).';

  return (
    <>
      <div className="note">{note}</div>
      <div className="toolbar">
        <input type="text" className="grow" placeholder="Search by user or detail..." value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <select value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }}>
          <option value="">All actions</option>
          {(state.data ? state.data.actions : []).map((a) => <option key={a}>{a}</option>)}
        </select>
      </div>
      <Async state={state}>
        {(data) => (
          <div className={'card' + (state.loading ? ' is-loading' : '')}>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Time</th><th>User</th><th>Action</th><th>Details</th></tr></thead>
                <tbody>
                  {data.items.map((l) => (
                    <tr key={l.id}>
                      <td className="muted">{fmtDateTime(l.time)}</td>
                      <td><strong>{l.userName}</strong><div className="muted small">{l.userRole}</div></td>
                      <td><span className={'badge ' + badgeClass(l.action)}>{l.action}</span></td>
                      <td>
                        {l.detail}
                        {l.subject && l.subject !== l.user && <div className="muted small">Document owner: {l.subjectName}</div>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!data.items.length && <div className="empty">No activity found.</div>}
            <Pagination page={data.page} pages={data.pages} total={data.total} onPage={setPage} />
          </div>
        )}
      </Async>
    </>
  );
}
