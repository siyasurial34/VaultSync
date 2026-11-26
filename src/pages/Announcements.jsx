import { useState } from 'react';
import { api, ApiError, qs } from '../api/client.js';
import { useApi } from '../hooks/useApi.js';
import { useAuth } from '../context/AuthContext.jsx';
import { endOfDay, toDateInput } from '../lib/format.js';
import { Async, Pagination } from '../components/Async.jsx';
import Modal from '../components/Modal.jsx';
import AnnouncementItem from '../components/AnnouncementItem.jsx';
import { useToast } from '../components/Toast.jsx';

/* Announcements board.
   Everyone logged in can read. Only Admin sees the create / edit / delete controls and the expired ones.
   The SERVER enforces the same rule (401 / 403 / 404 / 400), so these buttons are a convenience, not the security. */

const LIMITS = { titleMax: 100, messageMax: 1000 };

function AnnouncementForm({ editing, onClose, onSaved }) {
  const toast = useToast();
  const L = LIMITS;
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    title: editing ? editing.title : '',
    message: editing ? editing.message : '',
    important: editing ? editing.important : false,
    expiresAt: editing && editing.expiresAt ? toDateInput(editing.expiresAt) : ''
  });
  const [errors, setErrors] = useState({});
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  async function onSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    // The browser's date (end of that day) is sent as a timestamp, so time zones cannot shift the expiry
    const payload = { title: form.title, message: form.message, important: form.important, expiresAt: form.expiresAt ? endOfDay(form.expiresAt) : null };
    try {
      if (editing) await api.put('/announcements/' + editing.id, payload);
      else await api.post('/announcements', payload);
      toast(editing ? 'Announcement updated' : 'Announcement published');
      onSaved();
    } catch (err) {
      if (err instanceof ApiError && err.fields) setErrors(err.fields);
      else toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={editing ? 'Edit announcement' : 'Create announcement'} onClose={onClose}>
      <form onSubmit={onSubmit} noValidate>
        <div className="field">
          <label htmlFor="annTitle">Title</label>
          <input type="text" id="annTitle" maxLength={L.titleMax} placeholder="e.g. Fee receipt deadline"
            value={form.title} onChange={(e) => set('title', e.target.value)} />
          {errors.title && <div className="field-error">{errors.title}</div>}
        </div>
        <div className="field">
          <label htmlFor="annMessage">Message</label>
          <textarea id="annMessage" maxLength={L.messageMax} placeholder="What should everyone know?"
            value={form.message} onChange={(e) => set('message', e.target.value)} />
          <div className="hint">{form.message.length} / {L.messageMax}</div>
          {errors.message && <div className="field-error">{errors.message}</div>}
        </div>
        <div className="row">
          <div className="field">
            <label htmlFor="annExpiry">Expiry date (optional)</label>
            <input type="date" id="annExpiry" min={editing ? undefined : toDateInput(Date.now())}
              value={form.expiresAt} onChange={(e) => set('expiresAt', e.target.value)} />
            <div className="hint">
              Hidden from users after this date. Leave empty to keep it up.
              {editing && ' Pick a past date to take it down now.'}
            </div>
            {errors.expiresAt && <div className="field-error">{errors.expiresAt}</div>}
          </div>
          <div className="field">
            <label>Priority</label>
            <label className="checkline" htmlFor="annImportant">
              <input type="checkbox" id="annImportant" checked={form.important} onChange={(e) => set('important', e.target.checked)} />
              Mark as Important
            </label>
          </div>
        </div>
        <div className="modal-foot">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving...' : editing ? 'Save changes' : 'Publish'}</button>
        </div>
      </form>
    </Modal>
  );
}

export default function Announcements() {
  const { user } = useAuth();
  const toast = useToast();
  const isAdmin = user.role === 'Admin';
  const [filter, setFilter] = useState('all');          // Admin only: all | active | expired
  const [page, setPage] = useState(1);
  const [formState, setFormState] = useState(null);     // null | { editing: announcement | null }
  // The server only returns active announcements to non-admins, whatever `status` is asked for
  const state = useApi(() => api.get('/announcements' + qs({ status: filter, page, limit: 6 })), [filter, page]);

  async function onDelete(a) {
    if (!window.confirm('Delete "' + a.title + '"? This cannot be undone.')) return;
    try {
      await api.delete('/announcements/' + a.id);
      toast('Announcement deleted');
      state.reload();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  return (
    <div className="ann-page">
      <div className="toolbar">
        <div className="grow muted">
          {isAdmin
            ? 'You publish announcements for the whole organization. Everyone can read them; only you can change them.'
            : 'Notices from your organization\'s Admin.'}
        </div>
        {isAdmin && (
          <button type="button" className="btn btn-primary" onClick={() => setFormState({ editing: null })}>+ Create Announcement</button>
        )}
      </div>

      <Async state={state}>
        {(data) => (
          <>
            {isAdmin && data.counts && (
              <div className="chips">
                {[['all', 'All (' + data.counts.all + ')'], ['active', 'Active (' + data.counts.active + ')'], ['expired', 'Expired (' + data.counts.expired + ')']].map(([k, label]) => (
                  <span key={k} className={'chip ' + (filter === k ? 'on' : '')} onClick={() => { setFilter(k); setPage(1); }}>{label}</span>
                ))}
              </div>
            )}

            {data.items.length ? (
              <div className={'ann-list' + (state.loading ? ' is-loading' : '')}>
                {data.items.map((a) => (
                  <AnnouncementItem key={a.id} a={a} admin={isAdmin}
                    onEdit={(item) => setFormState({ editing: item })} onDelete={onDelete} />
                ))}
              </div>
            ) : (
              <div className="card empty">{isAdmin && filter !== 'all' ? 'Nothing in this view.' : 'No announcements right now.'}</div>
            )}
            <Pagination page={data.page} pages={data.pages} total={data.total} onPage={setPage} />
          </>
        )}
      </Async>

      {formState && (
        <AnnouncementForm editing={formState.editing} onClose={() => setFormState(null)}
          onSaved={() => { setFormState(null); state.reload(); }} />
      )}
    </div>
  );
}
