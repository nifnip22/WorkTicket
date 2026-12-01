import { z } from 'zod';

// The request body uses snake_case, in line with the API response.
export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Format email tidak valid').max(254),
  password: z.string().min(1, 'Password wajib diisi').max(128),
  device_info: z.string().trim().max(200).optional(),
});

export const refreshSchema = z.object({
  refresh_token: z.string().min(1, 'refresh_token wajib diisi'),
});

export const logoutSchema = refreshSchema;

export type LoginInput = z.infer<typeof loginSchema>;
export type RefreshInput = z.infer<typeof refreshSchema>;