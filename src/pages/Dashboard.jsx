import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { useApi } from '../hooks/useApi.js';
import { useAuth } from '../context/AuthContext.jsx';
import { fmtDate, fmtDateTime, fmtSize, daysUntil, expiryInfo } from '../lib/format.js';
import { Async } from '../components/Async.jsx';
import AnnouncementItem from '../components/AnnouncementItem.jsx';

/* Dashboard: different content for members (Users) and staff (Manager / Admin).
   The server works out the numbers for the logged-in role (GET /api/dashboard), the page only draws them.
   Nobody sees another person's private documents here: staff see request progress only. */

function Stat({ label, value, to, note }) {
  return (
    <Link className="card stat stat-link" to={to}>
      <div className="label">{label}</div>
      <div className="value">{value}</div>
      {note && <div className="muted small">{note}</div>}
    </Link>
  );
}

function Row({ left, right }) {
  return <li><span>{left}</span><span>{right}</span></li>;
}

function view(d, user) {
  const isAdmin = user.role === 'Admin';
  if (d.role === 'User') {
    const s = d.stats;
    return {
      welcomeSub: 'Your private vault and the requests assigned to you',
      stats: [
        <Stat key="1" label="Requests to do" value={s.todo} to="/requests" note={s.overdue ? 'Some are overdue' : ''} />,
        <Stat key="2" label="Awaiting review" value={s.awaiting} to="/requests" />,
        <Stat key="3" label="Approved" value={s.approved} to="/requests" />,
        <Stat key="4" label="Documents expiring soon" value={s.expiring} to="/documents" note="Within 30 days or expired" />
      ],
      leftTitle: 'Requests waiting for you',
      leftRows: d.todoList.length ? d.todoList.map((x) => (
        <Row key={x.id}
          left={<><strong>{x.title}</strong><br /><span className="muted small">from {x.createdByName}</span></>}
          right={x.status === 'Overdue' ? <span className="badge b-bad">Overdue</span> : <span className="badge">{fmtDate(x.deadline)}</span>} />
      )) : <li className="muted">Nothing pending. You are all caught up.</li>,
      rightTitle: 'Document validity',
      rightRows: d.validity.length ? d.validity.map((x) => {
        const info = expiryInfo(x);
        return <Row key={x.id} left={<strong>{x.name}</strong>} right={<span className={'badge ' + info.cls}>{info.text}</span>} />;
      }) : <li className="muted">Add a "valid till" date when uploading to get expiry warnings.</li>
    };
  }
  const s = d.stats;
  return {
    welcomeSub: isAdmin
      ? 'Organization overview. You manage accounts and requests; personal vaults stay private.'
      : 'Your requests and review queue',
    stats: [
      isAdmin
        ? <Stat key="1" label="Members" value={s.members} to="/users" />
        : <Stat key="1" label="My requests" value={s.myRequests} to="/requests" />,
      <Stat key="2" label={isAdmin ? 'Awaiting review (all)' : 'Awaiting my review'} value={s.awaiting} to="/requests" />,
      <Stat key="3" label="Approved" value={s.approved} to="/requests" />,
      <Stat key="4" label="Overdue submissions" value={s.overdue} to="/requests" />
    ],
    leftTitle: 'Needs your review',
    leftRows: d.reviewQueue.length ? d.reviewQueue.map((q) => (
      <Row key={q.id}
        left={<><strong>{q.userName}</strong><br /><span className="muted small">{q.requestTitle}</span></>}
        right={<span className="muted small">{fmtDate(q.submittedAt)}</span>} />
    )) : <li className="muted">No submissions waiting for your review.</li>,
    rightTitle: 'Overdue submissions',
    rightRows: d.overdueList.length ? d.overdueList.map((o) => (
      <Row key={o.requestId + o.person}
        left={<><strong>{o.person}</strong><br /><span className="muted small">{o.title}</span></>}
        right={<span className="badge b-bad">{Math.abs(daysUntil(o.deadline))}d late</span>} />
    )) : <li className="muted">Nobody is overdue.</li>
  };
}

export default function Dashboard() {
  const { user } = useAuth();
  const state = useApi(() => api.get('/dashboard'), []);

  return (
    <Async state={state}>
      {(d) => {
        const v = view(d, user);
        const pct = Math.min(100, (d.storage.used / d.storage.quota) * 100);
        return (
          <>
            <div className="welcome">
              <div>
                <h2>Welcome back, {user.name.split(' ')[0]}</h2>
                <div className="muted">{v.welcomeSub}</div>
              </div>
              <Link className="btn btn-primary" to="/documents?upload=1">+ Upload to my vault</Link>
            </div>

            <div className="grid-4">{v.stats}</div>

            <div className="card" style={{ marginBottom: 16 }} id="dashboardAnnouncements">
              <div className="card-head">
                <h2>Announcements</h2>
                <Link className="btn btn-sm" to="/announcements">View All</Link>
              </div>
              {d.announcements.length ? (
                <div className="ann-list">
                  {d.announcements.map((a) => <AnnouncementItem key={a.id} a={a} compact />)}
                </div>
              ) : <div className="muted">No announcements right now.</div>}
            </div>

            <div className="grid-2">
              <div className="card"><h2>{v.leftTitle}</h2><ul className="simple-list">{v.leftRows}</ul></div>
              <div className="card"><h2>{v.rightTitle}</h2><ul className="simple-list">{v.rightRows}</ul></div>
            </div>

            <div className="grid-2">
              <div className="card stat">
                <div className="label">My vault storage</div>
                <div className="value">{fmtSize(d.storage.used)}</div>
                <div className="bar"><div style={{ width: pct.toFixed(1) + '%' }} /></div>
                <div className="muted small">{pct.toFixed(1)}% of {fmtSize(d.storage.quota)} · {d.storage.documents} documents</div>
                {d.storage.byFolder.length > 0 && (
                  <ul className="simple-list" style={{ marginTop: 12 }}>
                    {d.storage.byFolder.filter((f) => f.folder).map((f) => <Row key={f.folder} left={f.folder} right={<span className="muted small">{fmtSize(f.bytes)} · {f.versions} file version{f.versions === 1 ? '' : 's'}</span>} />)}
                  </ul>
                )}
              </div>
              <div className="card">
                <h2>Recent activity</h2>
                <ul className="timeline">
                  {d.activity.length ? d.activity.map((l) => (
                    <li key={l.id}>
                      <span className="dot" />
                      <div>
                        <strong>{l.action}</strong> {l.detail}
                        <small>{l.userName} · {fmtDateTime(l.time)}</small>
                      </div>
                    </li>
                  )) : <li className="muted">No activity yet.</li>}
                </ul>
              </div>
            </div>
          </>
        );
      }}
    </Async>
  );
}
