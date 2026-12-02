import { z } from 'zod';
import { booleanQuery, paginationShape } from '../../schemas';

export const createVendorSchema = z.object({
  name: z.string().trim().min(1, 'Nama wajib diisi').max(150),
  contact_email: z.string().trim().toLowerCase().email('Format email tidak valid').max(254).optional(),
  contact_phone: z.string().trim().max(30).optional(),
  address: z.string().trim().max(500).optional(),
});

export const updateVendorSchema = z
  .object({
    name: z.string().trim().min(1, 'Nama wajib diisi').max(150).optional(),
    contact_email: z.string().trim().toLowerCase().email('Format email tidak valid').max(254).nullable().optional(),
    contact_phone: z.string().trim().max(30).nullable().optional(),
    address: z.string().trim().max(500).nullable().optional(),
    is_active: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'Minimal satu field harus diisi' });

export const listVendorsQuerySchema = z.object({
  ...paginationShape,
  is_active: booleanQuery.optional(),
  q: z.string().trim().min(1).max(100).optional(),
});

export type CreateVendorInput = z.infer<typeof createVendorSchema>;
export type UpdateVendorInput = z.infer<typeof updateVendorSchema>;
export type ListVendorsQuery = z.infer<typeof listVendorsQuerySchema>;