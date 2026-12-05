import { z } from 'zod';

export const registerDeviceSchema = z.object({
  fcm_token: z.string().trim().min(10, 'fcm_token tidak valid').max(500),
  platform: z.enum(['android', 'ios', 'web']),
});

export type RegisterDeviceInput = z.infer<typeof registerDeviceSchema>;