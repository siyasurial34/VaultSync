import { useState } from 'react';
import { api, qs } from '../api/client.js';
import { useApi, useDebounce } from '../hooks/useApi.js';
import { useAuth } from '../context/AuthContext.jsx';
import { Async, Pagination } from '../components/Async.jsx';
import { useToast } from '../components/Toast.jsx';

/* User Management (Admin only): add users, change roles, remove users. */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ROLES = ['Admin', 'Manager', 'User'];

export default function Users() {
  const { user: me } = useAuth();
  const toast = useToast();
  const [form, setForm] = useState({ name: '', email: '', role: 'User' });
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const search = useDebounce(q.trim(), 300);
  const state = useApi(() => api.get('/users' + qs({ q: search, page, limit: 8 })), [search, page]);

  async function onAdd(e) {
    e.preventDefault();
    const name = form.name.trim();
    const email = form.email.trim().toLowerCase();
    if (name.length < 2) { toast('Enter the user\'s name', 'error'); return; }
    if (!EMAIL_RE.test(email)) { toast('Enter a valid email', 'error'); return; }
    try {
      await api.post('/users', { name, email, role: form.role });
      setForm({ name: '', email: '', role: 'User' });
      toast('User added');
      state.reload();
    } catch (err) {
      toast((err.fields && Object.values(err.fields)[0]) || err.message, 'error');
    }
  }

  async function changeRole(id, role) {
    try {
      await api.patch('/users/' + id, { role });
      toast('Role updated');
    } catch (err) {
      toast(err.message, 'error');
    }
    state.reload();
  }

  async function remove(u) {
    if (!window.confirm('Remove ' + u.name + '? Their documents will stay in the system.')) return;
    try {
      await api.delete('/users/' + u.id);
      toast('User removed');
      state.reload();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  return (
    <>
      <div className="note">
        Admins manage <strong>accounts and roles</strong>, not personal files. Nobody, including the Admin, can browse another
        person's vault. Documents reach a reviewer only when the owner submits them to a request.
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h2>Add a user</h2>
        <form onSubmit={onAdd} noValidate>
          <div className="row" style={{ gridTemplateColumns: '1fr 1fr 160px auto', alignItems: 'end' }}>
            <div className="field" style={{ margin: 0 }}><label htmlFor="uName">Name</label>
              <input type="text" id="uName" placeholder="Full name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
            <div className="field" style={{ margin: 0 }}><label htmlFor="uEmail">Email</label>
              <input type="email" id="uEmail" placeholder="user@example.com" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
            <div className="field" style={{ margin: 0 }}><label htmlFor="uRole">Role</label>
              <select id="uRole" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
                <option>User</option><option>Manager</option><option>Admin</option>
              </select></div>
            <button className="btn btn-primary" type="submit">Add user</button>
          </div>
          <div className="hint">New users get the temporary password <strong>welcome123</strong>.</div>
        </form>
      </div>

      <div className="toolbar">
        <input type="text" className="grow" placeholder="Search by name or email..." value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
      </div>

      <Async state={state}>
        {(data) => (
          <div className={'card' + (state.loading ? ' is-loading' : '')}>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Name</th><th>Email</th><th>Organization</th><th>Role</th><th>Open requests</th><th></th></tr></thead>
                <tbody>
                  {data.items.map((u) => {
                    const isMe = u.id === me.id;
                    return (
                      <tr key={u.id}>
                        <td><strong>{u.name}</strong>{isMe && <> <span className="badge b-brand">You</span></>}</td>
                        <td>{u.email}</td>
                        <td>{u.org}</td>
                        <td>
                          <select style={{ width: 130 }} value={u.role} disabled={isMe} onChange={(e) => changeRole(u.id, e.target.value)}>
                            {ROLES.map((r) => <option key={r}>{r}</option>)}
                          </select>
                        </td>
                        <td>{u.openRequests}</td>
                        <td>{!isMe && <button type="button" className="btn btn-sm btn-danger" onClick={() => remove(u)}>Remove</button>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {!data.items.length && <div className="empty">No users match your search.</div>}
            <Pagination page={data.page} pages={data.pages} total={data.total} onPage={setPage} />
          </div>
        )}
      </Async>
    </>
  );
}
