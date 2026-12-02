import { Router } from 'express';
import { asyncHandler } from '../../middleware/asyncHandler';
import { authenticate } from '../../middleware/authenticate';
import { authorize } from '../../middleware/authorize';
import { validate } from '../../middleware/validate';
import * as controller from './users.controller';
import { createUserSchema, idParamSchema, listUsersQuerySchema, updateUserSchema } from './users.schema';

export const usersRouter = Router();

usersRouter.use(authenticate, authorize('admin', 'vendor'));

usersRouter.get('/', validate(listUsersQuerySchema, 'query'), asyncHandler(controller.list));
usersRouter.post('/', validate(createUserSchema), asyncHandler(controller.create));
usersRouter.get('/:id', validate(idParamSchema, 'params'), asyncHandler(controller.getById));
usersRouter.patch(
  '/:id',
  validate(idParamSchema, 'params'),
  validate(updateUserSchema),
  asyncHandler(controller.update),
);