import multer from 'multer';
import { config } from '../config.js';
import { HttpError } from '../utils/HttpError.js';

// Unknown URL -> 404
export function notFound(req, _res, next) {
  next(new HttpError(404, 'Route not found: ' + req.method + ' ' + req.originalUrl));
}

/* One place that turns every error into a clean JSON answer: { message, fields?, code? } */
export function errorHandler(err, _req, res, _next) {
  let status = 500;
  let body = { message: 'Something went wrong on the server' };

  if (err instanceof HttpError) {
    status = err.status;
    body = { message: err.message };
    if (err.fields) body.fields = err.fields;
    if (err.code) body.code = err.code;
  } else if (err.name === 'ValidationError' && err.errors) {            // Mongoose schema validation
    status = 400;
    const fields = {};
    Object.keys(err.errors).forEach((k) => { fields[k] = err.errors[k].message; });
    body = { message: 'Please fix the highlighted fields', fields };
  } else if (err.name === 'CastError') {                                 // malformed id such as /api/documents/abc
    status = 400;
    body = { message: 'Invalid id' };
  } else if (err.code === 11000) {                                       // unique index violated (duplicate email)
    status = 409;
    body = { message: 'That value is already in use' };
  } else if (err instanceof multer.MulterError) {                        // upload problems
    status = 400;
    body = { message: err.code === 'LIMIT_FILE_SIZE' ? 'File is larger than 10 MB' : err.message };
  } else if (err.type === 'entity.parse.failed') {                       // broken JSON body
    status = 400;
    body = { message: 'Request body is not valid JSON' };
  }

  if (status === 500) console.error(err);                                // only log real server faults
  if (status === 500 && config.env !== 'production' && err.message) body.detail = err.message;
  res.status(status).json(body);
}
