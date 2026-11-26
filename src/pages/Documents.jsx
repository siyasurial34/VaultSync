import { useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, ApiError, downloadFile, qs } from '../api/client.js';
import { useApi, useDebounce } from '../hooks/useApi.js';
import { fmtSize, fmtDate, fmtDateTime, typeOf, endOfDay, toDateInput, expiryInfo } from '../lib/format.js';
import { copyText, shareUrl } from '../lib/download.js';
import { FOLDERS, CATEGORIES, MAX_FILE_SIZE } from '../lib/constants.js';
import Modal from '../components/Modal.jsx';
import { Async, Pagination } from '../components/Async.jsx';
import { TypeBadge } from '../components/Badges.jsx';
import { useToast } from '../components/Toast.jsx';

/* My Vault: the signed-in person's own private documents.
   Upload (with a progress bar), search / filter / paging, favorites, share links, version history, delete.
   The list comes from GET /api/documents, which only ever returns the caller's own files. */

/* ---------------- upload ---------------- */
function UploadModal({ onClose, onDone }) {
  const toast = useToast();
  const fileRef = useRef(null);
  const [folder, setFolder] = useState(FOLDERS[0]);
  const [category, setCategory] = useState(CATEGORIES[0]);
  const [valid, setValid] = useState('');
  const [tags, setTags] = useState('');
  const [progress, setProgress] = useState(null);     // null = idle, 0..100 = uploading
  const [errors, setErrors] = useState({});

  async function onSubmit(e) {
    e.preventDefault();
    const chosen = Array.from(fileRef.current.files || []);
    // Quick checks in the browser; the server repeats them
    const files = chosen.filter((f) => typeOf(f.name) && f.size <= MAX_FILE_SIZE);
    if (!chosen.length) { setErrors({ files: 'Choose at least one file' }); return; }
    if (!files.length) { setErrors({ files: 'Only PDF, DOCX, PNG, JPG up to 10 MB are accepted' }); return; }

    const form = new FormData();
    files.forEach((f) => form.append('files', f));
    form.append('folder', folder);
    form.append('category', category);
    form.append('tags', tags);
    if (valid) form.append('validTill', endOfDay(valid));

    setErrors({});
    setProgress(0);
    try {
      const res = await api.upload('/documents', form, setProgress);
      const skipped = chosen.length - files.length + res.skipped.length;
      toast(res.created.length + ' file(s) uploaded' + (skipped ? ', ' + skipped + ' skipped (type/size)' : ''));
      onDone();
    } catch (err) {
      setProgress(null);
      if (err instanceof ApiError && err.fields) setErrors(err.fields);
      else toast(err.message, 'error');
    }
  }

  const uploading = progress !== null;
  return (
    <Modal title="Upload documents" onClose={uploading ? () => {} : onClose}>
      <form onSubmit={onSubmit}>
        <div className="field">
          <label htmlFor="upFiles">Files (PDF, DOCX, PNG, JPG - up to 10 MB each)</label>
          <input type="file" id="upFiles" ref={fileRef} multiple accept=".pdf,.docx,.png,.jpg,.jpeg" disabled={uploading} />
          <div className="hint">Select several files to bulk upload.</div>
          {errors.files && <div className="field-error">{errors.files}</div>}
        </div>
        <div className="row">
          <div className="field">
            <label htmlFor="upFolder">Folder</label>
            <select id="upFolder" value={folder} onChange={(e) => setFolder(e.target.value)}>
              {FOLDERS.map((f) => <option key={f}>{f}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="upCategory">Category</label>
            <select id="upCategory" value={category} onChange={(e) => setCategory(e.target.value)}>
              {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
            </select>
          </div>
        </div>
        <div className="field">
          <label htmlFor="upValid">Valid till (optional)</label>
          <input type="date" id="upValid" value={valid} onChange={(e) => setValid(e.target.value)} />
          <div className="hint">For IDs, certificates, etc. You will get expiry warnings on your dashboard.</div>
          {errors.validTill && <div className="field-error">{errors.validTill}</div>}
        </div>
        <div className="field">
          <label htmlFor="upTags">Tags</label>
          <input type="text" id="upTags" placeholder="e.g. result, semester (comma separated)" value={tags} onChange={(e) => setTags(e.target.value)} />
        </div>
        {uploading && (
          <div className="field">
            <div className="bar"><div style={{ width: progress + '%' }} /></div>
            <div className="hint">{progress < 100 ? 'Uploading... ' + progress + '%' : 'Saving...'}</div>
          </div>
        )}
        <div className="modal-foot">
          <button type="button" className="btn" onClick={onClose} disabled={uploading}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={uploading}>{uploading ? 'Uploading...' : 'Upload'}</button>
        </div>
      </form>
    </Modal>
  );
}

/* ---------------- share ---------------- */
function ShareModal({ doc, onClose }) {
  const toast = useToast();
  const [type, setType] = useState('Public');
  const [perm, setPerm] = useState('download');
  const [expiry, setExpiry] = useState(toDateInput(Date.now() + 7 * 86400000));
  const [max, setMax] = useState(5);
  const [pass, setPass] = useState('');
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);

  async function onSubmit(e) {
    e.preventDefault();
    const maxN = parseInt(max, 10);
    if (!expiry) { toast('Pick an expiry date', 'error'); return; }
    if (!(maxN >= 1)) { toast('Download limit must be at least 1', 'error'); return; }
    setBusy(true);
    try {
      const res = await api.post('/links', {
        docId: doc.id, type, permission: perm, expiry: endOfDay(expiry), maxDownloads: maxN, password: pass.trim()
      });
      setLink(shareUrl(res.link.token));
      toast('Share link created');
    } catch (err) {
      toast((err.fields && Object.values(err.fields)[0]) || err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Share document" onClose={onClose}>
      <div className="muted" style={{ marginBottom: 14 }}>{doc.name}</div>
      <form onSubmit={onSubmit}>
        <div className="row">
          <div className="field">
            <label htmlFor="shType">Link type</label>
            <select id="shType" value={type} onChange={(e) => setType(e.target.value)}>
              <option value="Public">Public (anyone with the link)</option>
              <option value="Private">Private (signed-in users only)</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="shPerm">Permission</label>
            <select id="shPerm" value={perm} onChange={(e) => setPerm(e.target.value)}>
              <option value="download">View and download</option>
              <option value="view">View only</option>
            </select>
          </div>
        </div>
        <div className="row">
          <div className="field">
            <label htmlFor="shExpiry">Expiry date</label>
            <input type="date" id="shExpiry" min={toDateInput(Date.now())} value={expiry} onChange={(e) => setExpiry(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="shMax">Download limit</label>
            <input type="number" id="shMax" min="1" max="100" value={max} onChange={(e) => setMax(e.target.value)} />
          </div>
        </div>
        <div className="field">
          <label htmlFor="shPass">Password (optional)</label>
          <input type="text" id="shPass" placeholder="Leave empty for no password" value={pass} onChange={(e) => setPass(e.target.value)} />
          <div className="hint">Stored only as a hash on the server.</div>
        </div>
        <div className="modal-foot">
          <button type="button" className="btn" onClick={onClose}>Close</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Creating...' : 'Create link'}</button>
        </div>
      </form>
      {link && (
        <div className="result-box">
          <strong>Link created</strong>
          <div className="link-box">
            <input type="text" readOnly value={link} />
            <button type="button" className="btn" onClick={() => copyText(link, () => toast('Link copied'), () => toast('Copy failed', 'error'))}>Copy</button>
          </div>
        </div>
      )}
    </Modal>
  );
}

/* ---------------- versions ---------------- */
function VersionModal({ doc: initial, onClose, onChanged }) {
  const toast = useToast();
  const fileRef = useRef(null);
  const [doc, setDoc] = useState(initial);            // updated from every server answer
  const [note, setNote] = useState('');
  const [progress, setProgress] = useState(null);
  const [cmp, setCmp] = useState({ a: null, b: null, shown: false });

  const versions = doc.versions.slice().sort((a, b) => b.v - a.v);
  const cmpA = cmp.a !== null ? cmp.a : versions[versions.length - 1].v;    // default: oldest vs newest
  const cmpB = cmp.b !== null ? cmp.b : versions[0].v;

  async function restore(v) {
    try {
      const res = await api.post('/documents/' + doc.id + '/restore', { version: v });
      setDoc(res.document);
      onChanged();
      toast('Restored to v' + v);
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async function uploadVersion() {
    const f = fileRef.current.files[0];
    if (!f) { toast('Choose a file first', 'error'); return; }
    if (typeOf(f.name) !== doc.type) { toast('New version must be the same file type (' + doc.type.toUpperCase() + ')', 'error'); return; }
    if (f.size > MAX_FILE_SIZE) { toast('File is larger than 10 MB', 'error'); return; }
    const form = new FormData();
    form.append('file', f);
    form.append('note', note);
    setProgress(0);
    try {
      const res = await api.upload('/documents/' + doc.id + '/versions', form, setProgress);
      setDoc(res.document);
      onChanged();
      toast('Version v' + res.document.currentVersion + ' uploaded');
      fileRef.current.value = '';
      setNote('');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setProgress(null);
    }
  }

  const a = doc.versions.find((x) => x.v === Number(cmpA));
  const b = doc.versions.find((x) => x.v === Number(cmpB));
  let compareView = null;
  if (cmp.shown && a && b) {
    if (a.v === b.v) {
      compareView = <div className="muted">Pick two different versions to compare.</div>;
    } else {
      const diff = b.size - a.size;
      const diffText = diff === 0 ? 'Same size' : (diff > 0 ? '+' : '-') + fmtSize(Math.abs(diff));
      compareView = (
        <>
          <table>
            <thead><tr><th></th><th>v{a.v}</th><th>v{b.v}</th></tr></thead>
            <tbody>
              <tr><td>Uploaded by</td><td>{a.by}</td><td>{b.by}</td></tr>
              <tr><td>Date</td><td>{fmtDateTime(a.date)}</td><td>{fmtDateTime(b.date)}</td></tr>
              <tr><td>Size</td><td>{fmtSize(a.size)}</td><td>{fmtSize(b.size)}</td></tr>
              <tr><td>Note</td><td>{a.note || '-'}</td><td>{b.note || '-'}</td></tr>
            </tbody>
          </table>
          <p className="muted" style={{ marginTop: 8 }}>Size change from v{a.v} to v{b.v}: <strong>{diffText}</strong></p>
        </>
      );
    }
  }

  return (
    <Modal title={'Version history: ' + doc.name} onClose={onClose} wide>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Version</th><th>Date</th><th>By</th><th>Size</th><th>Note</th><th></th></tr></thead>
          <tbody>
            {versions.map((v) => (
              <tr key={v.v}>
                <td><strong>v{v.v}</strong> {v.v === doc.currentVersion && <span className="badge b-ok">Current</span>}</td>
                <td>{fmtDateTime(v.date)}</td><td>{v.by}</td><td>{fmtSize(v.size)}</td><td>{v.note || ''}</td>
                <td className="actions">
                  <button type="button" className="btn btn-sm" onClick={() => downloadFile('/documents/' + doc.id + '/download' + qs({ version: v.v })).catch((e) => toast(e.message, 'error'))}>Download</button>
                  {v.v !== doc.currentVersion && <button type="button" className="btn btn-sm" onClick={() => restore(v.v)}>Restore</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2 style={{ fontSize: 15, margin: '20px 0 10px' }}>Upload a new version</h2>
      <div className="row">
        <div className="field"><input type="file" ref={fileRef} accept=".pdf,.docx,.png,.jpg,.jpeg" /></div>
        <div className="field"><input type="text" placeholder="What changed? (optional)" value={note} onChange={(e) => setNote(e.target.value)} /></div>
      </div>
      {progress !== null && <div className="bar" style={{ marginBottom: 10 }}><div style={{ width: progress + '%' }} /></div>}
      <button type="button" className="btn btn-primary" onClick={uploadVersion} disabled={progress !== null}>Upload new version</button>

      <h2 style={{ fontSize: 15, margin: '22px 0 10px' }}>Compare versions</h2>
      <div className="toolbar">
        <select value={cmpA} onChange={(e) => setCmp({ ...cmp, a: Number(e.target.value), b: cmpB })}>
          {versions.map((v) => <option key={v.v} value={v.v}>v{v.v}</option>)}
        </select>
        <span className="muted">vs</span>
        <select value={cmpB} onChange={(e) => setCmp({ ...cmp, b: Number(e.target.value), a: cmpA })}>
          {versions.map((v) => <option key={v.v} value={v.v}>v{v.v}</option>)}
        </select>
        <button type="button" className="btn" onClick={() => setCmp({ a: cmpA, b: cmpB, shown: true })}>Compare</button>
      </div>
      <div className="compare">{compareView}</div>
    </Modal>
  );
}

/* ---------------- page ---------------- */
export default function Documents() {
  const toast = useToast();
  const [params] = useSearchParams();
  const [filters, setFilters] = useState({ q: '', type: '', category: '', folder: 'All', fav: false });
  const [page, setPage] = useState(1);
  const [uploadOpen, setUploadOpen] = useState(params.get('upload') === '1');
  const [shareDoc, setShareDoc] = useState(null);
  const [versionDoc, setVersionDoc] = useState(null);
  const setF = (k, v) => { setFilters((f) => ({ ...f, [k]: v })); setPage(1); };

  const q = useDebounce(filters.q.trim(), 300);        // wait until the person stops typing before asking the server
  const state = useApi(() => api.get('/documents' + qs({
    q, type: filters.type, category: filters.category, folder: filters.folder === 'All' ? '' : filters.folder,
    favorite: filters.fav ? 'true' : '', page, limit: 8
  })), [q, filters.type, filters.category, filters.folder, filters.fav, page]);

  async function toggleFavorite(d) {
    try { await api.patch('/documents/' + d.id, { favorite: !d.favorite }); state.reload(); } catch (err) { toast(err.message, 'error'); }
  }

  async function download(d) {
    try {
      await downloadFile('/documents/' + d.id + '/download');
      toast('Download started');
      state.reload();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async function remove(d) {
    if (!window.confirm('Delete "' + d.name + '", revoke its share links and withdraw any pending submission?')) return;
    try {
      await api.delete('/documents/' + d.id);
      toast('Document deleted');
      state.reload();
    } catch (err) {
      toast(err.message, 'error');      // e.g. 409: part of an approved submission
    }
  }

  return (
    <>
      <div className="note">
        🔒 <strong>Private vault.</strong> Only you can see these documents. Others get access to a file only when you
        submit it to a request or share it through a link, and you can see who accessed it in Activity &amp; Access.
      </div>

      <div className="toolbar">
        <input type="text" className="grow" placeholder="Search by file name or tag..." value={filters.q} onChange={(e) => setF('q', e.target.value)} />
        <select value={filters.type} onChange={(e) => setF('type', e.target.value)}>
          <option value="">All types</option>
          <option value="pdf">PDF</option>
          <option value="docx">DOCX</option>
          <option value="image">Image</option>
        </select>
        <select value={filters.category} onChange={(e) => setF('category', e.target.value)}>
          <option value="">All categories</option>
          {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
        </select>
        <button type="button" className={'chip ' + (filters.fav ? 'on' : '')} onClick={() => setF('fav', !filters.fav)}>★ Favorites</button>
        <button type="button" className="btn btn-primary" onClick={() => setUploadOpen(true)}>+ Upload</button>
      </div>

      <div className="chips">
        {['All'].concat(FOLDERS).map((n) => (
          <span key={n} className={'chip ' + (filters.folder === n ? 'on' : '')} onClick={() => setF('folder', n)}>{n}</span>
        ))}
      </div>

      <Async state={state}>
        {(data) => (
          <div className={'card' + (state.loading ? ' is-loading' : '')}>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th></th><th>Name</th><th>Type</th><th>Category</th><th>Tags</th><th>Size</th><th>Uploaded</th><th>Valid till</th><th>Actions</th></tr>
                </thead>
                <tbody>
                  {data.items.map((d) => {
                    const exp = expiryInfo(d);
                    return (
                      <tr key={d.id}>
                        <td><button type="button" className={'star ' + (d.favorite ? 'on' : '')} title="Favorite" onClick={() => toggleFavorite(d)}>★</button></td>
                        <td><div className="fname">{d.name}</div><div className="muted small">v{d.currentVersion} · {d.folder}</div></td>
                        <td><TypeBadge type={d.type} /></td>
                        <td>{d.category}</td>
                        <td>{d.tags.map((t) => <span key={t} className="tag">{t}</span>)}</td>
                        <td>{fmtSize(d.size)}</td>
                        <td>{fmtDate(d.uploadedAt)}</td>
                        <td>{exp ? <span className={'badge ' + exp.cls}>{exp.text}</span> : <span className="muted">-</span>}</td>
                        <td className="actions">
                          <button type="button" className="btn btn-sm" onClick={() => setShareDoc(d)}>Share</button>
                          <button type="button" className="btn btn-sm" onClick={() => setVersionDoc(d)}>Versions</button>
                          <button type="button" className="btn btn-sm" onClick={() => download(d)}>Download</button>
                          <button type="button" className="btn btn-sm btn-danger" onClick={() => remove(d)}>Delete</button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {!data.items.length && <div className="empty">No documents match your search.</div>}
            <Pagination page={data.page} pages={data.pages} total={data.total} onPage={setPage} />
          </div>
        )}
      </Async>

      {uploadOpen && <UploadModal onClose={() => setUploadOpen(false)} onDone={() => { setUploadOpen(false); state.reload(); }} />}
      {shareDoc && <ShareModal doc={shareDoc} onClose={() => setShareDoc(null)} />}
      {versionDoc && <VersionModal doc={versionDoc} onClose={() => setVersionDoc(null)} onChanged={state.reload} />}
    </>
  );
}
