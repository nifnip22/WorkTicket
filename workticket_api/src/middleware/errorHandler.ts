import type { NextFunction, Request, Response } from 'express';
import { MulterError } from 'multer';
import { logger } from '../config/logger';
import { AppError, ErrorCode } from '../errors';

function send(res: Response, status: number, code: string, message: string, details: unknown = []) {
  res.status(status).json({ error: { code, message, details } });
}

export function notFoundHandler(_req: Request, res: Response) {
  send(res, 404, 'NOT_FOUND', 'Endpoint tidak ditemukan');
}

// Centralized error handling. MUST be registered last in app.ts.
export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof AppError) {
    return send(res, err.status, err.code, err.message, err.details ?? []);
  }

  // Error from body-parser (express.json)
  const type = typeof err === 'object' && err !== null ? (err as { type?: unknown }).type : undefined;
  if (type === 'entity.parse.failed') {
    return send(res, 400, 'INVALID_JSON', 'Body bukan JSON yang valid');
  }
  if (type === 'entity.too.large') {
    return send(res, 413, 'PAYLOAD_TOO_LARGE', 'Body terlalu besar');
  }

  if (err instanceof MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return send(res, 413, ErrorCode.PAYLOAD_TOO_LARGE, 'Ukuran file melebihi batas maksimal (10 MB)');
    }
    return send(res, 400, ErrorCode.VALIDATION_ERROR, `Gagal memproses file unggahan: ${err.message}`);
  }

  logger.error({ err }, 'Unhandled error');
  return send(res, 500, 'INTERNAL_ERROR', 'Terjadi kesalahan pada server');
}