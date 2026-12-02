import { z } from 'zod';
import { paginationShape } from '../../schemas';

const priorityEnum = z.enum(['low', 'medium', 'high', 'urgent']);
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

export const createTicketSchema = z.object({
  title: z.string().trim().min(3, 'Judul minimal 3 karakter').max(200),
  description: z.string().trim().max(5000).optional(),
  category: z.string().trim().max(100).optional(),
  priority: priorityEnum.default('medium'),
  location_text: z.string().trim().max(300).optional(),
  due_at: isoDate.refine((d) => d.getTime() > Date.now(), { message: 'due_at tidak boleh di masa lalu' }).optional(),
  vendor_id: z.string().uuid('vendor_id tidak valid'),
});

// `version` REQUIRED: the version of the ticket last seen by the client (optimistic locking).
export const updateTicketSchema = z
  .object({
    version: z.number().int().min(1, 'version wajib diisi'),
    title: z.string().trim().min(3, 'Judul minimal 3 karakter').max(200).optional(),
    description: z.string().trim().max(5000).nullable().optional(),
    category: z.string().trim().max(100).nullable().optional(),
    priority: priorityEnum.optional(),
    location_text: z.string().trim().max(300).nullable().optional(),
    due_at: isoDate.nullable().optional(),
    vendor_id: z.string().uuid('vendor_id tidak valid').optional(),
  })
  .refine((value) => Object.keys(value).some((key) => key !== 'version'), {
    message: 'Minimal satu field selain version harus diisi',
  });

export const listTicketsQuerySchema = z.object({
  ...paginationShape,
  status: statusEnum.optional(),
  priority: priorityEnum.optional(),
  q: z.string().trim().min(1).max(100).optional(),
});

export type CreateTicketInput = z.infer<typeof createTicketSchema>;
export type UpdateTicketInput = z.infer<typeof updateTicketSchema>;
export type ListTicketsQuery = z.infer<typeof listTicketsQuerySchema>;