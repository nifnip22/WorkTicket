import { Router } from 'express';

export const healthRouter = Router();

// GET /api/v1/health
// Used to check if the server is up (also used by the hosting provider during deployment).
healthRouter.get('/', (_req, res) => {
  res.status(200).json({
    data: {
      status: 'ok',
      uptime: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    },
  });
});