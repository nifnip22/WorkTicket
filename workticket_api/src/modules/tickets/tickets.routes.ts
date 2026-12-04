import { Router } from 'express';
import { asyncHandler } from '../../middleware/asyncHandler';
import { authenticate } from '../../middleware/authenticate';
import { authorize } from '../../middleware/authorize';
import { validate } from '../../middleware/validate';
import { idParamSchema } from '../../schemas';
import * as commentsController from '../comments/comments.controller';
import { createCommentSchema, listCommentsQuerySchema } from '../comments/comments.schema';
import { uploadSingleFile } from '../../middleware/upload';
import * as attachmentsController from '../attachments/attachments.controller';
import { uploadAttachmentSchema } from '../attachments/attachments.schema';
import * as controller from './tickets.controller';
import {
  assignTicketSchema,
  createTicketSchema,
  listTicketsQuerySchema,
  transitionTicketSchema,
  updateTicketSchema,
} from './tickets.schema';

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

// Assigning a technician: restricted to the vendor who owns the ticket (with limited data scope).
ticketsRouter.post(
  '/:id/assign',
  authorize('vendor'),
  validate(idParamSchema, 'params'),
  validate(assignTicketSchema),
  asyncHandler(controller.assign),
);

// Changing status: roles with the necessary permissions are determined by the state machine (state-machine.ts).
ticketsRouter.post(
  '/:id/transition',
  validate(idParamSchema, 'params'),
  validate(transitionTicketSchema),
  asyncHandler(controller.transition),
);

// Comment: all parties involved in the ticket.
ticketsRouter.get(
  '/:id/comments',
  validate(idParamSchema, 'params'),
  validate(listCommentsQuerySchema, 'query'),
  asyncHandler(commentsController.list),
);
ticketsRouter.post(
  '/:id/comments',
  validate(idParamSchema, 'params'),
  validate(createCommentSchema),
  asyncHandler(commentsController.create),
);
ticketsRouter.post(
  '/:id/attachments',
  validate(idParamSchema, 'params'),
  uploadSingleFile,
  validate(uploadAttachmentSchema),
  asyncHandler(attachmentsController.upload),
);