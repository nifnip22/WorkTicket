import { Router } from 'express';
import { asyncHandler } from '../../middleware/asyncHandler';
import { authenticate } from '../../middleware/authenticate';
import { validate } from '../../middleware/validate';
import * as controller from './devices.controller';
import { registerDeviceSchema } from './devices.schema';

export const devicesRouter = Router();

devicesRouter.use(authenticate);
devicesRouter.post('/', validate(registerDeviceSchema), asyncHandler(controller.register));