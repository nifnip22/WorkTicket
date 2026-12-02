import { Router } from 'express';
import { asyncHandler } from '../../middleware/asyncHandler';
import { authenticate } from '../../middleware/authenticate';
import { authorize } from '../../middleware/authorize';
import { validate } from '../../middleware/validate';
import { idParamSchema } from '../../schemas';
import * as controller from './tickets.controller';
import { createTicketSchema, listTicketsQuerySchema, updateTicketSchema } from './tickets.schema';

export const ticketsRouter = Router();

ticketsRouter.use(authenticate);

// List and details: all roles, with data scope automatically restricted (ticketScope).
ticketsRouter.get('/', validate(listTicketsQuerySchema, 'query'), asyncHandler(controller.list));
ticketsRouter.get('/:id', validate(idParamSchema, 'params'), asyncHandler(controller.getById));

// Creating and modifying ticket data: admins only.
ticketsRouter.post('/', authorize('admin'), validate(createTicketSchema), asyncHandler(controller.create));
ticketsRouter.patch(
  '/:id',
  authorize('admin'),
  validate(idParamSchema, 'params'),
  validate(updateTicketSchema),
  asyncHandler(controller.update),
);