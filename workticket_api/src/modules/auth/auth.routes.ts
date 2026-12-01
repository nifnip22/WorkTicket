import { Router } from 'express';
import { asyncHandler } from '../../middleware/asyncHandler';
import { authenticate } from '../../middleware/authenticate';
import { loginRateLimit } from '../../middleware/rateLimit';
import { validate } from '../../middleware/validate';
import * as controller from './auth.controller';
import { loginSchema, logoutSchema, refreshSchema } from './auth.schema';

export const authRouter = Router();

authRouter.post('/login', loginRateLimit, validate(loginSchema), asyncHandler(controller.login));
authRouter.post('/refresh', validate(refreshSchema), asyncHandler(controller.refresh));
authRouter.post('/logout', authenticate, validate(logoutSchema), asyncHandler(controller.logout));
authRouter.get('/me', authenticate, asyncHandler(controller.me));