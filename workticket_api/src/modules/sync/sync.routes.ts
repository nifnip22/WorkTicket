import { Router } from 'express';
import { asyncHandler } from '../../middleware/asyncHandler';
import { authenticate } from '../../middleware/authenticate';
import { validate } from '../../middleware/validate';
import * as controller from './sync.controller';
import { syncPullQuerySchema, syncPushSchema } from './sync.schema';

export const syncRouter = Router();

syncRouter.use(authenticate);

syncRouter.get('/pull', validate(syncPullQuerySchema, 'query'), asyncHandler(controller.pull));
syncRouter.post('/push', validate(syncPushSchema), asyncHandler(controller.push));