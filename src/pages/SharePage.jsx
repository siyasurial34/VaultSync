import { useEffect, useRef, useState } from 'react';
import { Link as RouterLink, useParams } from 'react-router-dom';
import { api, downloadFile } from '../api/client.js';
import { useBodyClass, useTitle } from '../lib/hooks.js';
import { fmtDate, fmtSize } from '../lib/format.js';
import { Loading } from '../components/Async.jsx';
import { useToast } from '../components/Toast.jsx';

/* Public page opened from a share link (#/share/TOKEN).
   Every check (exists, active, not expired, download limit, private, password) is done by the SERVER,
   which also records each outcome in the document OWNER's activity trail. This page only shows the result. */

const BLOCKED_MSG = {
  LINK_EXPIRED: 'This link has expired.',
  LINK_EXHAUSTED: 'The download limit for this link has been reached.',
  LINK_REVOKED: 'This link was revoked by its owner.'
};

export default function SharePage() {
  useBodyClass('share');
  useTitle('VaultSync - Shared Document');
  const { token } = useParams();
  const toast = useToast();
  // view: loading | notfound | blocked | private | nodoc | error | password | doc
  const [view, setView] = useState({ name: 'loading' });
  const [info, setInfo] = useState(null);          // document details once unlocked
  const [pw, setPw] = useState('');
  const [pwMsg, setPwMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const started = useRef(null);                    // token already asked about (React StrictMode runs effects twice in development)

  function showError(err) {
    if (err.code === 'NOT_FOUND') setView({ name: 'notfound' });
    else if (err.code && err.code.indexOf('LINK_') === 0) setView({ name: 'blocked', code: err.code });
    else if (err.code === 'LOGIN_REQUIRED') setView({ name: 'private' });
    else if (err.code === 'NO_DOC') setView({ name: 'nodoc' });
    else setView({ name: 'error', message: err.message });
  }

  async function open(password) {
    const details = await api.post('/share/' + token + '/open', { password });
    setInfo(details);
    setView({ name: 'doc' });
  }

  useEffect(() => {
    if (started.current === token) return;           // ask the server once per link, but again when the link in the URL changes
    started.current = token;
    setView({ name: 'loading' });
    setInfo(null);
    setPw('');
    setPwMsg('');
    api.get('/share/' + token)
      .then((meta) => (meta.requiresPassword ? setView({ name: 'password' }) : open('')))
      .catch(showError);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  async function onUnlock(e) {
    e.preventDefault();
    setBusy(true);
    try {
      await open(pw);
      setPwMsg('');
    } catch (err) {
      if (err.code === 'WRONG_PASSWORD') setPwMsg('Incorrect password.');
      else showError(err);
    } finally {
      setBusy(false);
    }
  }

  async function onDownload() {
    try {
      await downloadFile('/share/' + token + '/download', { method: 'POST', body: { password: pw } });   // the server re-checks everything
      setInfo((i) => ({ ...i, downloads: i.downloads + 1 }));
      toast('Download started');
    } catch (err) {
      if (err.code && err.code.indexOf('LINK_') === 0) { toast('This link is no longer available', 'error'); setView({ name: 'blocked', code: err.code }); }
      else toast(err.message, 'error');
    }
  }

  function problem(icon, title, msg) {
    return <><div className="big-icon">{icon}</div><h2>{title}</h2><p className="muted">{msg}</p></>;
  }

  let body;
  if (view.name === 'loading') body = <Loading />;
  else if (view.name === 'notfound') body = problem('⚠', 'Link not found', 'This link does not exist or has been removed.');
  else if (view.name === 'blocked') body = problem('⛔', 'Link unavailable', BLOCKED_MSG[view.code] || 'This link is no longer available.');
  else if (view.name === 'nodoc') body = problem('⚠', 'Document unavailable', 'The shared document no longer exists.');
  else if (view.name === 'error') body = problem('⚠', 'Something went wrong', view.message);
  else if (view.name === 'private') {
    body = (
      <>
        <div className="big-icon">🔒</div><h2>Private link</h2>
        <p className="muted">Only signed-in VaultSync users can open this link.</p>
        <RouterLink className="btn btn-primary" style={{ marginTop: 14 }} to="/login">Go to login</RouterLink>
      </>
    );
  } else if (view.name === 'password') {
    body = (
      <>
        <div className="big-icon">🔑</div><h2>Password required</h2>
        <p className="muted">Enter the password to open this document.</p>
        <form onSubmit={onUnlock} style={{ marginTop: 14 }}>
          <input type="password" placeholder="Password" autoComplete="off" value={pw} onChange={(e) => setPw(e.target.value)} />
          <div className="error-text">{pwMsg}</div>
          <button className="btn btn-primary" style={{ width: '100%', marginTop: 6 }} type="submit" disabled={busy}>{busy ? 'Checking...' : 'Unlock'}</button>
        </form>
      </>
    );
  } else {
    const canDownload = info.permission === 'download';
    body = (
      <>
        <div className="big-icon">📄</div><h2>{info.name}</h2>
        <p className="muted">Shared by {info.ownerName}</p>
        <div className="share-meta">
          <div><span className="muted">Size</span><span>{fmtSize(info.size)}</span></div>
          <div><span className="muted">Link expires</span><span>{fmtDate(info.expiry)}</span></div>
          <div><span className="muted">Downloads left</span><span>{Math.max(0, info.maxDownloads - info.downloads)} of {info.maxDownloads}</span></div>
          <div><span className="muted">Permission</span><span>{canDownload ? 'View + download' : 'View only'}</span></div>
        </div>
        {canDownload
          ? <button type="button" className="btn btn-primary" style={{ width: '100%' }} onClick={onDownload}>Download</button>
          : <div className="badge b-warn">Download is disabled for this link</div>}
      </>
    );
  }

  return (
    <div className="share-card">
      <div className="share-brand">VaultSync</div>
      {body}
    </div>
  );
}
