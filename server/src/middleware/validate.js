import { validationResult } from 'express-validator';
import { HttpError } from '../utils/HttpError.js';

/* Put after a list of express-validator rules. If any rule failed, answer 400 with one message per field:
   { message: 'Please fix the highlighted fields', fields: { title: '...', ... } } */
export function checkValidation(req, _res, next) {
  const result = validationResult(req);
  if (result.isEmpty()) return next();
  const fields = {};
  result.array().forEach((e) => { if (!fields[e.path]) fields[e.path] = e.msg; });
  throw new HttpError(400, 'Please fix the highlighted fields', { fields });
}

export const validate = (...rules) => [...rules, checkValidation];
