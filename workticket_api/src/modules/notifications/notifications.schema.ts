import { z } from 'zod';
import { paginationShape } from '../../schemas';

export const listNotificationsQuerySchema = z.object({
  ...paginationShape,
  unread_only: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});

export type ListNotificationsQuery = z.infer<typeof listNotificationsQuerySchema>;