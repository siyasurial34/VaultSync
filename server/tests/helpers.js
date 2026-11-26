/* Test setup. IMPORTANT: this file must be imported first, because it sets the environment
   variables that src/config.js reads. Tests use their own database (vaultsync_test) and upload folder. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret';
process.env.MONGODB_URI = process.env.MONGODB_URI_TEST || 'mongodb://127.0.0.1:27017/vaultsync_test';
process.env.UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vaultsync-uploads-'));

const { default: mongoose } = await import('mongoose');
const { default: request } = await import('supertest');
const { createApp } = await import('../src/app.js');
const { seedDatabase } = await import('../src/seed.js');
const { config } = await import('../src/config.js');

export { mongoose, request, config };
export const app = createApp();

export async function startDatabase() {
  await mongoose.connect(config.mongoUri);
  await seedDatabase();
}
export async function stopDatabase() {
  await mongoose.disconnect();
  fs.rmSync(config.uploadDir, { recursive: true, force: true });
}

export const ACCOUNTS = {
  admin: ['admin@vaultsync.com', 'admin123'],
  manager: ['manager@vaultsync.com', 'manager123'],
  riya: ['user@vaultsync.com', 'user123'],
  kabir: ['kabir@vaultsync.com', 'user123']
};

// Log in and return an object with authenticated request helpers
export async function loginAs(name) {
  const [email, password] = ACCOUNTS[name];
  const res = await request(app).post('/api/auth/login').send({ email, password });
  if (res.status !== 200) throw new Error('login failed for ' + name + ': ' + JSON.stringify(res.body));
  const auth = { Authorization: 'Bearer ' + res.body.token };
  return {
    token: res.body.token, user: res.body.user,
    get: (url) => request(app).get(url).set(auth),
    post: (url) => request(app).post(url).set(auth),
    put: (url) => request(app).put(url).set(auth),
    patch: (url) => request(app).patch(url).set(auth),
    delete: (url) => request(app).delete(url).set(auth)
  };
}
