import { env } from './config/env';
import { logger } from './config/logger';
import { app } from './app';
import { startDueSoonReminderJob } from './jobs/dueSoonReminder';

let dueSoonJob: ReturnType<typeof startDueSoonReminderJob> = null;

const server = app.listen(env.PORT, () => {
  logger.info(`WorkTicket API berjalan di http://localhost:${env.PORT}/api/v1 (${env.NODE_ENV})`);
  dueSoonJob = startDueSoonReminderJob();
});

function shutdown(signal: string) {
  logger.info(`${signal} diterima, menutup server...`);
  dueSoonJob?.stop();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));