import { Router } from 'express';
import { asyncHandler } from '../../middleware/asyncHandler';
import { authenticate } from '../../middleware/authenticate';
import { validate } from '../../middleware/validate';
import { idParamSchema } from '../../schemas';
import * as controller from './attachments.controller';

export const attachmentsRouter = Router();

attachmentsRouter.use(authenticate);

attachmentsRouter.get('/:id/download', validate(idParamSchema, 'params'), asyncHandler(controller.download));
attachmentsRouter.delete('/:id', validate(idParamSchema, 'params'), asyncHandler(controller.remove));