// workticket_api/src/config/env.ts
//
// The only place where `process.env` is accessed. Other files import `env`
// from here, ensuring that the values ​​are validated and typed.
//
// Bun automatically loads `.env` files, so the `dotenv` package is not required.
// If you ever switch to Node, run it using `node --env-file=.env ...`
// or install `dotenv` and import 'dotenv/config' on the first line of this file.
//
// Rule: Only variables currently used by the code should be validated here.
// Add new variables alongside the features that utilize them
// (see the "Phase 2", "Phase 4", and "Phase 5" markers below).
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  PORT: z.coerce.number().int().positive().default(3000),

  // Database connection address for the application and Prisma.
  DATABASE_URL: z
    .string()
    .regex(/^postgres(ql)?:\/\//, "harus diawali postgresql://"),

  // Phase 2: Authentication
  JWT_ACCESS_SECRET: z.string().min(32, "minimal 32 karakter"),
  JWT_REFRESH_SECRET: z.string().min(32, "minimal 32 karakter"),
  JWT_ACCESS_EXPIRES_IN: z.string().default("15m"),
  JWT_REFRESH_EXPIRES_IN: z.string().default("14d"),

  // Phase 4: add STORAGE_DRIVER ('local' | 's3'), UPLOAD_DIR, and S3_*.
  STORAGE_DRIVER: z.enum(["local", "s3"]).default("local"),
  UPLOAD_DIR: z.string().min(1).default("uploads"),

  // Phase 5: add FIREBASE_SERVICE_ACCOUNT.
  // Phase 5: Notifications (FCM)
  FIREBASE_SERVICE_ACCOUNT: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? v : undefined)),
});

const parsed = schema
  .refine((e) => e.JWT_ACCESS_SECRET !== e.JWT_REFRESH_SECRET, {
    message: "JWT_ACCESS_SECRET dan JWT_REFRESH_SECRET harus berbeda",
    path: ["JWT_REFRESH_SECRET"],
  })
  .safeParse(process.env);

if (!parsed.success) {
  console.error("Konfigurasi .env tidak valid:");
  for (const issue of parsed.error.issues) {
    console.error(`  - ${issue.path.map(String).join(".")}: ${issue.message}`);
  }
  process.exit(1);
}

export const env = parsed.data;
export type Env = typeof env;
