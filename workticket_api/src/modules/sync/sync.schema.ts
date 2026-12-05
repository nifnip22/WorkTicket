import { z } from 'zod';

const statusEnum = z.enum([
  'open',
  'assigned',
  'in_progress',
  'waiting_review',
  'completed',
  'rejected',
  'cancelled',
]);

const isoDate = z
  .string()
  .datetime({ offset: true })
  .transform((value) => new Date(value));

export const syncPullQuerySchema = z.object({
  since: isoDate.optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});

const addCommentOpSchema = z.object({
  client_op_id: z.string().trim().min(1, 'client_op_id wajib diisi').max(100),
  type: z.literal('add_comment'),
  payload: z.object({
    ticket_id: z.string().uuid('ticket_id tidak valid'),
    body: z.string().trim().min(1, 'Komentar tidak boleh kosong').max(2000),
  }),
});

const transitionTicketOpSchema = z.object({
  client_op_id: z.string().trim().min(1, 'client_op_id wajib diisi').max(100),
  type: z.literal('transition_ticket'),
  payload: z.object({
    ticket_id: z.string().uuid('ticket_id tidak valid'),
    to: statusEnum,
    note: z.string().trim().min(1).max(1000).optional(),
    version: z.number().int().min(1, 'version wajib diisi'),
  }),
});

export const syncOperationSchema = z.discriminatedUnion('type', [
  addCommentOpSchema,
  transitionTicketOpSchema,
]);

export const syncPushSchema = z.object({
  operations: z.array(syncOperationSchema).min(1, 'Minimal satu operasi').max(50, 'Maksimal 50 operasi per batch'),
});

export type SyncPullQuery = z.infer<typeof syncPullQuerySchema>;
export type SyncOperationInput = z.infer<typeof syncOperationSchema>;
export type SyncPushInput = z.infer<typeof syncPushSchema>;