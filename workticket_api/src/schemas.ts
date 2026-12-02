import { z } from 'zod';

export const idParamSchema = z.object({
  id: z.string().uuid('ID tidak valid'),
});

export const paginationShape = {
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
};

export const booleanQuery = z.enum(['true', 'false']).transform((value) => value === 'true');

export function toSkipTake(page: number, limit: number) {
  return { skip: (page - 1) * limit, take: limit };
}

export function toMeta(page: number, limit: number, total: number) {
  return { page, limit, total };
}