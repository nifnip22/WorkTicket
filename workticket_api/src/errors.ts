// API RESPONSE CONVENTION
//   Success: { "data": ... }                              (for lists, include "meta": { page, limit, total })
//   Failure: { "error": { "code", "message", "details" } }  (details is always an array)
// HTTP Codes: 200/201 for success, 204 for no body, 400 for validation errors, 401 for unauthenticated or invalid token,
// 403 for unauthorized, 404 for not found, 409 for conflict, 422 for business rule violations,
// 429 for too many attempts, 500 for server errors.
// Clients should use the `code` field for logic, while the `message` field is intended solely for display purposes.

export const ErrorCode = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  INVALID_JSON: 'INVALID_JSON',
  PAYLOAD_TOO_LARGE: 'PAYLOAD_TOO_LARGE',
  UNAUTHORIZED: 'UNAUTHORIZED',
  TOKEN_EXPIRED: 'TOKEN_EXPIRED',
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  INVALID_REFRESH_TOKEN: 'INVALID_REFRESH_TOKEN',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  EMAIL_ALREADY_USED: 'EMAIL_ALREADY_USED',
  VENDOR_NOT_FOUND: 'VENDOR_NOT_FOUND',
  CANNOT_DEACTIVATE_SELF: 'CANNOT_DEACTIVATE_SELF',
  VERSION_CONFLICT: 'VERSION_CONFLICT',
  INVALID_TRANSITION: 'INVALID_TRANSITION',
  TICKET_READ_ONLY: 'TICKET_READ_ONLY',
  VENDOR_CHANGE_NOT_ALLOWED: 'VENDOR_CHANGE_NOT_ALLOWED',
  INVALID_TECHNICIAN: 'INVALID_TECHNICIAN',
  TOO_MANY_REQUESTS: 'TOO_MANY_REQUESTS',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  UNSUPPORTED_MEDIA_TYPE: 'UNSUPPORTED_MEDIA_TYPE',
  AFTER_ATTACHMENT_REQUIRED: 'AFTER_ATTACHMENT_REQUIRED',
} as const;
 
/** An error intentionally thrown by the application. The errorHandler converts it into the response shown above. */
export class AppError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;
 
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}
 
export const notFound = (message = 'Data tidak ditemukan') =>
  new AppError(404, ErrorCode.NOT_FOUND, message);
 
export const forbidden = (message = 'Anda tidak berhak mengakses sumber daya ini') =>
  new AppError(403, ErrorCode.FORBIDDEN, message);
 
export const validationError = (details: { field: string; message: string }[]) =>
  new AppError(400, ErrorCode.VALIDATION_ERROR, 'Data yang dikirim tidak valid', details);
 
/** The client sent an outdated `version`. The client must reload the data and then try again. */
export const versionConflict = (currentVersion: number) =>
  new AppError(409, ErrorCode.VERSION_CONFLICT, 'Data sudah diubah pihak lain. Muat ulang lalu coba lagi.', [
    { field: 'version', message: `Versi saat ini: ${currentVersion}`, current_version: currentVersion },
  ]);
 
export const invalidTransition = (from: string, to: string, reason?: string) =>
  new AppError(422, ErrorCode.INVALID_TRANSITION, reason ?? `Perubahan status dari ${from} ke ${to} tidak diizinkan`);