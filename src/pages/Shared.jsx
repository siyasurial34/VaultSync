import { useState } from 'react';
import { api, qs } from '../api/client.js';
import { useApi } from '../hooks/useApi.js';
import { fmtDate } from '../lib/format.js';
import { copyText, shareUrl } from '../lib/download.js';
import { Async, Pagination } from '../components/Async.jsx';
import { useToast } from '../components/Toast.jsx';

const BADGE = { active: 'b-ok', expired: 'b-bad', exhausted: 'b-warn', revoked: 'b-bad' };

export default function Shared() {
  const toast = useToast();
  const [page, setPage] = useState(1);
  const state = useApi(() => api.get('/links' + qs({ page, limit: 10 })), [page]);

  async function revoke(id) {
    if (!window.confirm('Revoke this link? It will stop working immediately.')) return;
    try {
      await api.patch('/links/' + id + '/revoke');
      toast('Link revoked');
      state.reload();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  return (
    <>
      <p className="muted" style={{ marginBottom: 14 }}>
        Links you created from your private vault. You decide who gets access, for how long and how many times. Create a new link from My Vault.
      </p>
      <Async state={state}>
        {(data) => (
          <div className={'card' + (state.loading ? ' is-loading' : '')}>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Document</th><th>Type</th><th>Permission</th><th>Password</th><th>Expires</th><th>Downloads</th><th>Created by</th><th>Status</th><th>Actions</th></tr>
                </thead>
                <tbody>
                  {data.items.map((l) => (
                    <tr key={l.id}>
                      <td><div className="fname">{l.docName}</div></td>
                      <td>{l.type}</td>
                      <td>{l.permission === 'download' ? 'View + download' : 'View only'}</td>
                      <td>{l.hasPassword ? 'Yes' : 'No'}</td>
                      <td>{fmtDate(l.expiry)}</td>
                      <td>{l.downloads} / {l.maxDownloads}</td>
                      <td>{l.createdByName}</td>
                      <td><span className={'badge ' + BADGE[l.status]}>{l.status.charAt(0).toUpperCase() + l.status.slice(1)}</span></td>
                      <td className="actions">
                        <button type="button" className="btn btn-sm" onClick={() => copyText(shareUrl(l.token), () => toast('Link copied'), () => toast('Copy failed', 'error'))}>Copy link</button>
                        {l.status === 'active' && <button type="button" className="btn btn-sm btn-danger" onClick={() => revoke(l.id)}>Revoke</button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!data.items.length && <div className="empty">No share links yet.</div>}
            <Pagination page={data.page} pages={data.pages} total={data.total} onPage={setPage} />
          </div>
        )}
      </Async>
    </>
  );
}
