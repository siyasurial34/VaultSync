import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { User } from '../models/User.js';
import { HttpError } from '../utils/HttpError.js';

export function signToken(user) {
  return jwt.sign({ sub: user.id }, config.jwtSecret, { expiresIn: config.jwtExpiresIn });
}

async function userFromRequest(req) {
  const [scheme, token] = (req.headers.authorization || '').split(' ');
  if (scheme !== 'Bearer' || !token) return null;
  const payload = jwt.verify(token, config.jwtSecret);   // throws if forged or expired
  // The user is loaded from the database on EVERY request, so the role used for permission
  // checks is always the current one (a token cannot keep an old or forged role).
  return User.findById(payload.sub);
}

// Protected routes: a valid token is required
export async function authenticate(req, _res, next) {
  const [scheme, token] = (req.headers.authorization || '').split(' ');
  if (scheme !== 'Bearer' || !token) throw new HttpError(401, 'Please log in to continue');
  let user;
  try { user = await userFromRequest(req); } catch { throw new HttpError(401, 'Your session has expired. Please log in again.'); }
  if (!user) throw new HttpError(401, 'Your session has expired. Please log in again.');
  req.user = user;
  next();
}

// Public routes that behave differently for signed-in people (share links): the token is optional
export async function optionalAuth(req, _res, next) {
  try { req.user = await userFromRequest(req); } catch { req.user = null; }
  next();
}

// Role-based access control: allow only the listed roles
export const requireRole = (...roles) => (req, _res, next) => {
  if (!roles.includes(req.user.role)) throw new HttpError(403, 'You do not have permission to do this');
  next();
};
