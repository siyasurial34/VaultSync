import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { typeOf } from '../utils/fileType.js';

fs.mkdirSync(config.uploadDir, { recursive: true });

/* Multer reads multipart/form-data (file uploads). Files are saved in the uploads folder under a
   random name, so a user-supplied file name can never overwrite or escape the folder. */
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, config.uploadDir),
  filename: (_req, file, cb) => cb(null, crypto.randomUUID() + path.extname(file.originalname).toLowerCase())
});

// Only PDF, DOCX, PNG and JPG are accepted; other files are skipped and reported back in req.skipped
function fileFilter(req, file, cb) {
  if (typeOf(file.originalname)) return cb(null, true);
  (req.skipped = req.skipped || []).push(file.originalname);
  cb(null, false);
}

const upload = multer({ storage, fileFilter, limits: { fileSize: config.maxFileSize, files: 10 } });

export const uploadMany = upload.array('files', 10);
export const uploadOne = upload.single('file');

// Delete uploaded files again (used when a request fails after Multer already saved them)
export function discard(files) {
  (files || []).forEach((f) => fs.promises.unlink(f.path).catch(() => {}));
}
export function filePath(storedName) {
  return path.join(config.uploadDir, path.basename(storedName));
}
