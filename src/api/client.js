/* The ONLY place that talks to the server.
   - adds the JWT (Authorization: Bearer ...) to every request
   - turns error answers into an ApiError the pages can show (message + per-field messages)
   - tells the app when the token stops working (401), so it can log the person out */
const BASE = import.meta.env.VITE_API_URL || '/api';
const TOKEN_KEY = 'vs_token';

export function getToken() {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
}
export function setToken(token) {
  try { localStorage.setItem(TOKEN_KEY, token); } catch { /* storage blocked: the person just has to log in again */ }
}
export function clearToken() {
  try { localStorage.removeItem(TOKEN_KEY); } catch { /* nothing to clear */ }
}

export class ApiError extends Error {
  constructor(status, message, fields, code) {
    super(message);
    this.name = 'ApiError';
    this.status = status;     // HTTP status (0 = server not reachable)
    this.fields = fields || null;
    this.code = code || null;
  }
}

async function request(path, { method = 'GET', body, form, raw = false } = {}) {
  const headers = {};
  const token = getToken();
  if (token) headers.Authorization = 'Bearer ' + token;
  let payload;
  if (form) {
    payload = form;                                        // FormData: the browser sets the multipart header itself
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetch(BASE + path, { method, headers, body: payload });
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Check that the API is running.');
  }

  if (!res.ok) {
    let data = {};
    try { data = await res.json(); } catch { /* not JSON */ }
    if (res.status === 401 && token && path !== '/auth/login') window.dispatchEvent(new Event('vs:unauthorized'));
    throw new ApiError(res.status, data.message || 'Request failed (' + res.status + ')', data.fields, data.code);
  }
  return raw ? res : res.json();
}

/* File upload with a progress percentage. fetch() cannot report upload progress, so XMLHttpRequest is used here. */
function upload(path, form, onProgress) {
  return new Promise((resolve, reject) => {
    const token = getToken();
    const xhr = new XMLHttpRequest();
    xhr.open('POST', BASE + path);
    if (token) xhr.setRequestHeader('Authorization', 'Bearer ' + token);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable && onProgress) onProgress(Math.round((e.loaded / e.total) * 100)); };
    xhr.onerror = () => reject(new ApiError(0, 'Cannot reach the server. Check that the API is running.'));
    xhr.onload = () => {
      let data = {};
      try { data = JSON.parse(xhr.responseText); } catch { /* not JSON */ }
      if (xhr.status >= 200 && xhr.status < 300) { resolve(data); return; }
      if (xhr.status === 401 && token) window.dispatchEvent(new Event('vs:unauthorized'));
      reject(new ApiError(xhr.status, data.message || 'Upload failed (' + xhr.status + ')', data.fields, data.code));
    };
    xhr.send(form);
  });
}

export const api = {
  get: (path) => request(path),
  post: (path, body) => request(path, { method: 'POST', body }),
  put: (path, body) => request(path, { method: 'PUT', body }),
  patch: (path, body) => request(path, { method: 'PATCH', body }),
  delete: (path) => request(path, { method: 'DELETE' }),
  upload                                                                 // multipart/form-data (files) with a progress callback
};

// Builds "?a=1&b=2" and skips empty values
export function qs(params) {
  const p = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => { if (v !== '' && v !== null && v !== undefined && v !== false) p.set(k, v); });
  const s = p.toString();
  return s ? '?' + s : '';
}

// Downloads a file through fetch (so the Authorization header can be sent), then saves it from memory
export async function downloadFile(path, { method = 'GET', body } = {}) {
  const res = await request(path, { method, body, raw: true });
  const blob = await res.blob();
  const header = res.headers.get('Content-Disposition') || '';
  const match = /filename\*=UTF-8''([^;]+)/i.exec(header) || /filename="?([^";]+)"?/i.exec(header);
  const name = match ? decodeURIComponent(match[1]) : 'download';
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
