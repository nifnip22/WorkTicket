import { Router } from 'express';
import { asyncHandler } from '../../middleware/asyncHandler';
import { authenticate } from '../../middleware/authenticate';
import { validate } from '../../middleware/validate';
import { idParamSchema } from '../../schemas';
import * as controller from './notifications.controller';
import { listNotificationsQuerySchema } from './notifications.schema';

export const notificationsRouter = Router();

notificationsRouter.use(authenticate);

notificationsRouter.get(
  '/',
  validate(listNotificationsQuerySchema, 'query'),
  asyncHandler(controller.list),
);
notificationsRouter.patch(
  '/:id/read',
  validate(idParamSchema, 'params'),
  asyncHandler(controller.markRead),
);
notificationsRouter.post('/read-all', asyncHandler(controller.markAllRead));