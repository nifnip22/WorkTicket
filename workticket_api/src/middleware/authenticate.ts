import type { NextFunction, Request, Response } from 'express';
import { errors } from 'jose';
import { AppError } from '../errors';
import { verifyAccessToken, type AuthUser } from '../modules/auth/tokens';

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    return next(new AppError(401, 'UNAUTHORIZED', 'Token tidak ditemukan'));
  }

  try {
    req.user = await verifyAccessToken(header.slice('Bearer '.length).trim());
    next();
  } catch (err) {
    if (err instanceof errors.JWTExpired) {
      return next(new AppError(401, 'TOKEN_EXPIRED', 'Token kedaluwarsa'));
    }
    next(new AppError(401, 'UNAUTHORIZED', 'Token tidak valid'));
  }
}