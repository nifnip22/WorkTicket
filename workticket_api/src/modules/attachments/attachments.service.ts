import { randomUUID } from 'node:crypto';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { fileTypeFromBuffer } from 'file-type';
import { logger } from '../../config/logger';
import { AppError, ErrorCode, forbidden, notFound, validationError } from '../../errors';
import { storage } from '../../storage';
import type { AuthUser } from '../auth/tokens';
import { FINAL_STATUSES, type TicketStatus } from '../tickets/state-machine';
import * as ticketsRepo from '../tickets/tickets.repository';
import * as repo from './attachments.repository';
import type { AttachmentKind } from './attachments.schema';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_PDF_BYTES = 10 * 1024 * 1024; // 10 MB

const ALLOWED_MIME: Record<string, { ext: string; maxBytes: number; label: string }> = {
  'image/jpeg': { ext: 'jpg', maxBytes: MAX_IMAGE_BYTES, label: 'foto (maks 5 MB)' },
  'image/png': { ext: 'png', maxBytes: MAX_IMAGE_BYTES, label: 'foto (maks 5 MB)' },
  'image/webp': { ext: 'webp', maxBytes: MAX_IMAGE_BYTES, label: 'foto (maks 5 MB)' },
  'application/pdf': { ext: 'pdf', maxBytes: MAX_PDF_BYTES, label: 'PDF (maks 10 MB)' },
};

type AttachmentRow = Awaited<ReturnType<typeof repo.create>>;

function toResponse(a: AttachmentRow) {
  return {
    id: a.id,
    ticket_id: a.ticketId,
    uploaded_by: {
      id: a.uploadedBy.id,
      full_name: a.uploadedBy.fullName,
      role: a.uploadedBy.role,
    },
    file_name: a.fileName,
    mime_type: a.mimeType,
    size_bytes: a.sizeBytes,
    kind: a.kind,
    download_url: `/api/v1/attachments/${a.id}/download`,
    created_at: a.createdAt,
    updated_at: a.updatedAt,
  };
}

function canAccessTicket(
  actor: AuthUser,
  ticket: { vendorId: string | null; assignedToId: string | null },
): boolean {
  if (actor.role === 'admin') return true;
  if (actor.role === 'vendor') return Boolean(actor.vendorId && ticket.vendorId === actor.vendorId);
  if (actor.role === 'technician') return ticket.assignedToId === actor.id;
  return false;
}

function assertWritableTicket(status: TicketStatus) {
  if (FINAL_STATUSES.includes(status)) {
    throw new AppError(
      422,
      ErrorCode.TICKET_READ_ONLY,
      'Tiket yang sudah selesai atau dibatalkan tidak dapat diubah',
    );
  }
}

export async function upload(
  actor: AuthUser,
  ticketId: string,
  file: Express.Multer.File | undefined,
  kind: AttachmentKind,
) {
  if (!file) {
    throw validationError([{ field: 'file', message: 'File lampiran wajib diunggah' }]);
  }

  const ticket = await ticketsRepo.findBasic({ id: ticketId, deletedAt: null });
  if (!ticket) throw notFound('Tiket tidak ditemukan');
  if (!canAccessTicket(actor, ticket)) {
    throw forbidden('Anda tidak berhak mengunggah lampiran pada tiket ini');
  }
  assertWritableTicket(ticket.status);

  // Deteksi tipe file asli berdasarkan magic bytes (bukan ekstensi atau header klien).
  const detected = await fileTypeFromBuffer(file.buffer);
  const rule = detected ? ALLOWED_MIME[detected.mime] : undefined;
  if (!detected || !rule) {
    throw new AppError(
      415,
      ErrorCode.UNSUPPORTED_MEDIA_TYPE,
      'Format file tidak didukung. Gunakan JPG, PNG, WEBP, atau PDF.',
    );
  }

  if (file.size > rule.maxBytes) {
    throw new AppError(
      413,
      ErrorCode.PAYLOAD_TOO_LARGE,
      `Ukuran file melebihi batas untuk ${rule.label}`,
    );
  }

  const fileKey = `tickets/${ticket.id}/${randomUUID()}.${rule.ext}`;
  const displayName = path.basename(file.originalname).trim() || `attachment.${rule.ext}`;

  await storage.put({
    key: fileKey,
    body: file.buffer,
    contentType: detected.mime,
  });

  try {
    const saved = await repo.create({
      ticketId: ticket.id,
      uploadedById: actor.id,
      fileKey,
      fileName: displayName,
      mimeType: detected.mime,
      sizeBytes: file.size,
      kind,
    });
    return toResponse(saved);
  } catch (err) {
    // Hapus file dari storage jika insert ke database gagal (mencegah orphan file).
    await storage.delete(fileKey).catch(() => {});
    throw err;
  }
}

export type DownloadResult =
  | { mode: 'redirect'; url: string }
  | { mode: 'stream'; stream: Readable; fileName: string; mimeType: string; sizeBytes: number };

export async function download(actor: AuthUser, attachmentId: string): Promise<DownloadResult> {
  const attachment = await repo.findByIdWithTicket(attachmentId);
  if (!attachment) throw notFound('Lampiran tidak ditemukan');
  if (!canAccessTicket(actor, attachment.ticket)) {
    throw forbidden('Anda tidak berhak mengunduh lampiran ini');
  }

  const signedUrl = await storage.getSignedUrl(attachment.fileKey, 300);
  if (signedUrl) {
    return { mode: 'redirect', url: signedUrl };
  }

  try {
    const stream = await storage.get(attachment.fileKey);
    return {
      mode: 'stream',
      stream,
      fileName: attachment.fileName,
      mimeType: attachment.mimeType,
      sizeBytes: attachment.sizeBytes,
    };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') {
      throw notFound('File lampiran tidak ditemukan di penyimpanan');
    }
    throw err;
  }
}

export async function remove(actor: AuthUser, attachmentId: string): Promise<void> {
  const attachment = await repo.findByIdWithTicket(attachmentId);
  if (!attachment) throw notFound('Lampiran tidak ditemukan');

  const isOwner = attachment.uploadedById === actor.id;
  if (actor.role !== 'admin' && !isOwner) {
    throw forbidden('Hanya pengunggah atau admin yang dapat menghapus lampiran');
  }
  assertWritableTicket(attachment.ticket.status);

  const deleted = await repo.softDelete(attachment.id);
  if (!deleted) throw notFound('Lampiran tidak ditemukan');

  await storage.delete(attachment.fileKey).catch((err) => {
    logger.warn({ err, fileKey: attachment.fileKey }, 'Gagal menghapus file fisik lampiran');
  });
}