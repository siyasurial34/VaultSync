import { Router } from 'express';
import { body } from 'express-validator';
import { User } from '../models/User.js';
import { validate } from '../middleware/validate.js';
import { authenticate, signToken } from '../middleware/auth.js';
import { HttpError } from '../utils/HttpError.js';
import { record } from '../utils/activity.js';
import { userJson } from '../utils/serialize.js';

const router = Router();

const emailRule = body('email').trim().toLowerCase().isEmail().withMessage('Enter a valid email address');

// POST /api/auth/register: anyone can create an account, but it is always a plain "User"
router.post('/register',
  validate(
    body('name').trim().isLength({ min: 2, max: 60 }).withMessage('Please enter your name'),
    emailRule,
    body('password').isLength({ min: 6, max: 100 }).withMessage('Password must be at least 6 characters'),
    body('org').optional({ values: 'falsy' }).trim().isLength({ max: 80 }).withMessage('Organization name is too long')
  ),
  async (req, res) => {
    const { name, email, password, org } = req.body;
    if (await User.exists({ email })) {
      throw new HttpError(409, 'An account with this email already exists.', { fields: { email: 'An account with this email already exists.' } });
    }
    const user = await User.create({ name, email, password, role: 'User', org: org || 'Demo University' });
    await record('Register', 'New account created', email, { scope: 'org' });
    res.status(201).json({ user: userJson(user) });
  });

// POST /api/auth/login: checks the password hash and returns a signed JWT
router.post('/login',
  validate(emailRule, body('password').notEmpty().withMessage('Enter your password')),
  async (req, res) => {
    const { email, password } = req.body;
    const user = await User.findOne({ email }).select('+password');          // password is hidden unless asked for
    if (!user || !(await user.comparePassword(password))) {
      await record('Failed Login', 'Attempt for ' + email, email, { scope: 'org' });
      throw new HttpError(401, 'Invalid email or password.');                // same message for both cases on purpose
    }
    await record('Login', 'Signed in', user.email, { scope: 'org' });
    res.json({ token: signToken(user), user: userJson(user) });
  });

// GET /api/auth/me: who am I? (used by the React app when the page is reloaded)
router.get('/me', authenticate, (req, res) => res.json({ user: userJson(req.user) }));

// POST /api/auth/logout: tokens are stateless, so the browser discards it; the server only records the event
router.post('/logout', authenticate, async (req, res) => {
  await record('Logout', 'Signed out', req.user.email, { scope: 'org' });
  res.json({ ok: true });
});

export default router;
