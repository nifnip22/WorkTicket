import { z } from 'zod';

const roleEnum = z.enum(['admin', 'vendor', 'technician']);

export const idParamSchema = z.object({
  id: z.string().uuid('ID tidak valid'),
});

export const createUserSchema = z.object({
  email: z.string().trim().toLowerCase().email('Format email tidak valid').max(254),
  password: z.string().min(8, 'Password minimal 8 karakter').max(128),
  full_name: z.string().trim().min(1, 'Nama wajib diisi').max(120),
  phone: z.string().trim().max(30).optional(),
  role: roleEnum.default('technician'),
  vendor_id: z.string().uuid('vendor_id tidak valid').optional(),
});

export const updateUserSchema = z
  .object({
    full_name: z.string().trim().min(1, 'Nama wajib diisi').max(120).optional(),
    phone: z.string().trim().max(30).nullable().optional(), // null = hapus nomor telepon
    is_active: z.boolean().optional(),
    password: z.string().min(8, 'Password minimal 8 karakter').max(128).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'Minimal satu field harus diisi' });

export const listUsersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  role: roleEnum.optional(),
  vendor_id: z.string().uuid('vendor_id tidak valid').optional(),
  is_active: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
  q: z.string().trim().min(1).max(100).optional(),
});

export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>;