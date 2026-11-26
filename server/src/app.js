import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { config } from './config.js';
import { notFound, errorHandler } from './middleware/error.js';
import authRoutes from './routes/auth.routes.js';
import usersRoutes from './routes/users.routes.js';
import documentsRoutes from './routes/documents.routes.js';
import linksRoutes from './routes/links.routes.js';
import shareRoutes from './routes/share.routes.js';
import requestsRoutes from './routes/requests.routes.js';
import submissionsRoutes from './routes/submissions.routes.js';
import announcementsRoutes from './routes/announcements.routes.js';
import activityRoutes from './routes/activity.routes.js';
import dashboardRoutes from './routes/dashboard.routes.js';

/* The Express application. It is created here (without listening) so tests can use it directly. */
export function createApp() {
  const app = express();

  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));   // safe default headers
  app.use(cors({                                                              // only the React app's address may call the API
    origin: config.clientOrigin.split(',').map((s) => s.trim()),
    exposedHeaders: ['Content-Disposition']
  }));
  app.use(express.json({ limit: '100kb' }));                                  // read JSON request bodies
  if (config.env !== 'test') app.use(morgan('dev'));                          // request logging

  app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
  app.use('/api/auth', authRoutes);
  app.use('/api/users', usersRoutes);
  app.use('/api/documents', documentsRoutes);
  app.use('/api/links', linksRoutes);
  app.use('/api/share', shareRoutes);
  app.use('/api/requests', requestsRoutes);
  app.use('/api/submissions', submissionsRoutes);
  app.use('/api/announcements', announcementsRoutes);
  app.use('/api/activity', activityRoutes);
  app.use('/api/dashboard', dashboardRoutes);

  app.use(notFound);        // unknown URL -> 404
  app.use(errorHandler);    // every error ends here -> clean JSON
  return app;
}
