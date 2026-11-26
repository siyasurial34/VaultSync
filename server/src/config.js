/* Central place for settings. Values come from environment variables (the .env file),
   so secrets and addresses are never written inside the code. */
import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

dotenv.config({ quiet: true });

const here = path.dirname(fileURLToPath(import.meta.url));

export const config = {
  env: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT) || 5000,
  mongoUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/vaultsync',
  jwtSecret: process.env.JWT_SECRET || 'dev-only-secret-change-me',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '8h',
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  uploadDir: process.env.UPLOAD_DIR || path.resolve(here, '..', 'uploads'),
  maxFileSize: 10 * 1024 * 1024,           // 10 MB per file
  quota: 100 * 1024 * 1024                 // storage quota shown on the dashboard
};

if (config.env === 'production' && !process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET must be set in production');
}

export const FOLDERS = ['General', 'Academics', 'Finance', 'HR', 'Projects'];
export const CATEGORIES = ['Report', 'Certificate', 'Invoice', 'Contract', 'Notes', 'Other'];
export const FILE_TYPES = ['pdf', 'docx', 'image'];
export const ROLES = ['Admin', 'Manager', 'User'];
