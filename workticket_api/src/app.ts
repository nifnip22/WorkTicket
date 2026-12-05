// Assemble the Express application (middleware + routes), but do NOT start
// the server. This allows tests (Supertest) to import the `app` without
// opening a port. The server is started in server.ts.
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { docsRouter } from './docs';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { authRouter } from './modules/auth/auth.routes';
import { healthRouter } from './modules/health/health.routes';
import { ticketsRouter } from './modules/tickets/tickets.routes';
import { usersRouter } from './modules/users/users.routes';
import { vendorsRouter } from './modules/vendors/vendors.routes';
import { attachmentsRouter } from './modules/attachments/attachments.routes';
import { devicesRouter } from './modules/devices/devices.routes';
import { notificationsRouter } from './modules/notifications/notifications.routes';
import { syncRouter } from './modules/sync/sync.routes';

export const app = express();

// Swagger UI requires scripts and styles that are blocked by the CSP in Helmet's default configuration, so /docs
// is mounted BEFORE the global Helmet middleware. API routes defined below continue to use the full Helmet configuration.
app.use('/docs', docsRouter);

app.use(helmet());
app.use(cors()); // development: all origins allowed; restrict in production if necessary
app.use(express.json({ limit: '1mb' }));

// Route. Other modules are registered here as the phases progress.
app.use('/api/v1/health', healthRouter);
app.use('/api/v1/auth', authRouter);
app.use('/api/v1/users', usersRouter);
app.use('/api/v1/vendors', vendorsRouter);
app.use('/api/v1/tickets', ticketsRouter);
app.use('/api/v1/attachments', attachmentsRouter);
app.use('/api/v1/devices', devicesRouter);
app.use('/api/v1/notifications', notificationsRouter);
app.use('/api/v1/sync', syncRouter);

app.use(notFoundHandler); // 404 for unknown routes
app.use(errorHandler); // MUST be last