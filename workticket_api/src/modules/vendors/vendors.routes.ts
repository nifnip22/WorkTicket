import { Router } from 'express';
import { asyncHandler } from '../../middleware/asyncHandler';
import { authenticate } from '../../middleware/authenticate';
import { authorize } from '../../middleware/authorize';
import { validate } from '../../middleware/validate';
import { idParamSchema } from '../../schemas';
import * as controller from './vendors.controller';
import { createVendorSchema, listVendorsQuerySchema, updateVendorSchema } from './vendors.schema';

export const vendorsRouter = Router();

// All vendor routes are for admin only.
vendorsRouter.use(authenticate, authorize('admin'));

vendorsRouter.get('/', validate(listVendorsQuerySchema, 'query'), asyncHandler(controller.list));
vendorsRouter.post('/', validate(createVendorSchema), asyncHandler(controller.create));
vendorsRouter.get('/:id', validate(idParamSchema, 'params'), asyncHandler(controller.getById));
vendorsRouter.patch(
  '/:id',
  validate(idParamSchema, 'params'),
  validate(updateVendorSchema),
  asyncHandler(controller.update),
);