import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../errors';
import type { Role } from '../modules/auth/tokens';

export function authorize(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      return next(new AppError(401, 'UNAUTHORIZED', 'Belum login'));
    }
    if (!roles.includes(req.user.role)) {
      return next(new AppError(403, 'FORBIDDEN', 'Anda tidak berhak mengakses sumber daya ini'));
    }
    next();
  };
}