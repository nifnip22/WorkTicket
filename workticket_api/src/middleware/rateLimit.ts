import { rateLimit } from 'express-rate-limit';
import { env } from '../config/env';
import { AppError } from '../errors';

// Maximum of 5 FAILED login attempts per minute per IP. Successful logins are not counted.
// Disabled when NODE_ENV=test to prevent integration tests from blocking each other.
export const loginRateLimit = rateLimit({
  windowMs: 60_000,
  limit: 5,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: () => env.NODE_ENV === 'test',
  handler: (_req, _res, next) =>
    next(new AppError(429, 'TOO_MANY_REQUESTS', 'Terlalu banyak percobaan login. Coba lagi sebentar lagi.')),
});