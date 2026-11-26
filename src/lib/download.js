export function copyText(text, onDone, onFail) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(onDone, onFail);
    return;
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  document.body.appendChild(ta);
  ta.select();
  try { document.execCommand('copy'); onDone(); } catch (e) { onFail(); }
  ta.remove();
}

// Public address of a share link, e.g. http://localhost:5173/#/share/abc123
export function shareUrl(token) {
  return window.location.href.split('#')[0] + '#/share/' + token;
}
