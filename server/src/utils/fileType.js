/* Allowed upload types: returns 'pdf' | 'docx' | 'image' | null */
export function typeOf(filename) {
  const ext = String(filename).split('.').pop().toLowerCase();
  if (ext === 'pdf') return 'pdf';
  if (ext === 'docx') return 'docx';
  if (['png', 'jpg', 'jpeg'].includes(ext)) return 'image';
  return null;
}
