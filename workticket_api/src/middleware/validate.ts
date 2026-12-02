// Validates req.body, req.query, or req.params using a Zod schema. On failure: returns 400
// with a VALIDATION_ERROR code and a list of the problematic fields.
//  - body   : the parsed result replaces req.body (includes trimming, lowercasing, etc.)
//  - query  : the parsed result is stored in res.locals.query (req.query is read-only in Express 5)
//  - params : the parsed result is stored in res.locals.params
import type { NextFunction, Request, Response } from 'express';
import type { ZodType } from 'zod';
import { AppError } from '../errors';

type Source = 'body' | 'query' | 'params';

export function validate(schema: ZodType, source: Source = 'body') {
  return (req: Request, res: Response, next: NextFunction) => {
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      const details = result.error.issues.map((issue) => ({
        field: issue.path.map(String).join('.'),
        message: issue.message,
      }));
      return next(new AppError(400, 'VALIDATION_ERROR', 'Data yang dikirim tidak valid', details));
    }
    if (source === 'body') {
      req.body = result.data;
    } else {
      res.locals[source] = result.data;
    }
    next();
  };
}