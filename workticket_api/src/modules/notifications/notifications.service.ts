import { randomUUID } from "node:crypto";
import type { Prisma } from "../../../generated/prisma/client";
import { sendFcmMulticast } from "../../config/firebase";
import { logger } from "../../config/logger";
import * as devicesRepo from "../devices/devices.repository";
import type { TicketStatus } from "../tickets/state-machine";
import * as repo from "./notifications.repository";
import { notFound } from '../../errors';
import { toMeta, toSkipTake } from '../../schemas';
import type { AuthUser } from '../auth/tokens';
import type { ListNotificationsQuery } from './notifications.schema';

export interface PendingPush {
  notificationId: string;
  userId: string;
  type: string;
  title: string;
  body: string;
  ticketId: string;
}

const STATUS_BODY: Record<TicketStatus, (ticketNumber: string) => string> = {
  open: (n) => `Tiket ${n} dibuka`,
  assigned: (n) => `Tiket ${n} telah ditugaskan`,
  in_progress: (n) => `Tiket ${n} mulai dikerjakan`,
  waiting_review: (n) => `Tiket ${n} masuk tahap review`,
  completed: (n) => `Tiket ${n} telah selesai`,
  rejected: (n) => `Hasil tiket ${n} ditolak, lihat catatan admin`,
  cancelled: (n) => `Tiket ${n} dibatalkan`,
};

async function createNotificationsInTx(
  tx: Prisma.TransactionClient,
  args: {
    recipientIds: (string | null | undefined)[];
    excludeUserId?: string;
    type: string;
    title: string;
    body: string;
    ticketId: string;
  },
): Promise<PendingPush[]> {
  const uniqueIds = Array.from(
    new Set(
      args.recipientIds.filter(
        (id): id is string => Boolean(id) && id !== args.excludeUserId,
      ),
    ),
  );
  if (uniqueIds.length === 0) return [];

  const pending: PendingPush[] = uniqueIds.map((userId) => ({
    notificationId: randomUUID(),
    userId,
    type: args.type,
    title: args.title,
    body: args.body,
    ticketId: args.ticketId,
  }));

  await repo.createManyInTx(
    tx,
    pending.map((p) => ({
      id: p.notificationId,
      userId: p.userId,
      type: p.type,
      title: p.title,
      body: p.body,
      data: {
        type: p.type,
        ticket_id: p.ticketId,
        notification_id: p.notificationId,
      },
    })),
  );

  return pending;
}

/** 1) New ticket for a vendor -> all active vendor managers for the relevant vendor. */
export async function notifyTicketCreatedInTx(
  tx: Prisma.TransactionClient,
  args: {
    ticketId: string;
    ticketNumber: string;
    vendorId: string | null;
    actorId: string;
  },
): Promise<PendingPush[]> {
  if (!args.vendorId) return [];
  const vendorUserIds = await repo.findActiveVendorUserIds(tx, args.vendorId);
  return createNotificationsInTx(tx, {
    recipientIds: vendorUserIds,
    excludeUserId: args.actorId,
    type: "ticket_created",
    title: "Tiket Baru",
    body: `Tiket ${args.ticketNumber} menunggu penugasan`,
    ticketId: args.ticketId,
  });
}

/** 2) Technician assignment -> assigned technician. */
export function notifyTicketAssignedInTx(
  tx: Prisma.TransactionClient,
  args: {
    ticketId: string;
    ticketNumber: string;
    technicianId: string;
    actorId: string;
  },
): Promise<PendingPush[]> {
  return createNotificationsInTx(tx, {
    recipientIds: [args.technicianId],
    excludeUserId: args.actorId,
    type: "ticket_assigned",
    title: "Penugasan Tiket",
    body: `Tiket ${args.ticketNumber} ditugaskan kepada Anda`,
    ticketId: args.ticketId,
  });
}

/** 3 & 4) Status changes and rejection of results. */
export async function notifyStatusChangedInTx(
  tx: Prisma.TransactionClient,
  args: {
    ticketId: string;
    ticketNumber: string;
    toStatus: TicketStatus;
    createdById: string;
    vendorId: string | null;
    assignedToId: string | null;
    actorId: string;
  },
): Promise<PendingPush[]> {
  if (args.toStatus === "rejected") {
    return createNotificationsInTx(tx, {
      recipientIds: [args.assignedToId],
      excludeUserId: args.actorId,
      type: "ticket_rejected",
      title: "Hasil Pekerjaan Ditolak",
      body: STATUS_BODY.rejected(args.ticketNumber),
      ticketId: args.ticketId,
    });
  }

  const vendorUserIds = args.vendorId
    ? await repo.findActiveVendorUserIds(tx, args.vendorId)
    : [];

  return createNotificationsInTx(tx, {
    recipientIds: [args.createdById, args.assignedToId, ...vendorUserIds],
    excludeUserId: args.actorId,
    type: "status_changed",
    title: "Status Tiket Berubah",
    body: STATUS_BODY[args.toStatus](args.ticketNumber),
    ticketId: args.ticketId,
  });
}

/** 5) New comment -> all parties involved in the ticket, excluding the author of the comment. */
export async function notifyNewCommentInTx(
  tx: Prisma.TransactionClient,
  args: {
    ticketId: string;
    ticketNumber: string;
    createdById: string;
    vendorId: string | null;
    assignedToId: string | null;
    actorId: string;
  },
): Promise<PendingPush[]> {
  const vendorUserIds = args.vendorId
    ? await repo.findActiveVendorUserIds(tx, args.vendorId)
    : [];

  return createNotificationsInTx(tx, {
    recipientIds: [args.createdById, args.assignedToId, ...vendorUserIds],
    excludeUserId: args.actorId,
    type: "new_comment",
    title: "Komentar Baru",
    body: `Komentar baru pada tiket ${args.ticketNumber}`,
    ticketId: args.ticketId,
  });
}

/**
 * Send an FCM push notification AFTER the database transaction has been committed.
 * Failures do not throw errors to the caller; they are simply recorded in the logs.
 * Tokens reported as invalid by FCM are automatically removed from the database.
 */
export async function dispatchPush(items: PendingPush[]): Promise<void> {
  if (items.length === 0) return;

  try {
    const userIds = Array.from(new Set(items.map((i) => i.userId)));
    const rows = await devicesRepo.findTokensByUserIds(userIds);
    if (rows.length === 0) return;

    const tokensByUser = new Map<string, string[]>();
    for (const row of rows) {
      const list = tokensByUser.get(row.userId) ?? [];
      list.push(row.fcmToken);
      tokensByUser.set(row.userId, list);
    }

    const invalidTokens: string[] = [];
    for (const item of items) {
      const tokens = tokensByUser.get(item.userId) ?? [];
      if (tokens.length === 0) continue;

      const result = await sendFcmMulticast({
        tokens,
        title: item.title,
        body: item.body,
        data: {
          type: item.type,
          ticket_id: item.ticketId,
          notification_id: item.notificationId,
        },
      });
      invalidTokens.push(...result.invalidTokens);
    }

    if (invalidTokens.length > 0) {
      const deleted = await devicesRepo.deleteByTokens(invalidTokens);
      logger.info({ deleted }, "Menghapus FCM token tidak valid");
    }
  } catch (err) {
    logger.error({ err }, "Gagal memproses pengiriman push notification FCM");
  }
}

function toResponse(n: {
  id: string;
  type: string;
  title: string;
  body: string;
  data: unknown;
  readAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: n.id,
    type: n.type,
    title: n.title,
    body: n.body,
    data: n.data,
    read_at: n.readAt,
    created_at: n.createdAt,
    updated_at: n.updatedAt,
  };
}

export async function list(actor: AuthUser, q: ListNotificationsQuery) {
  const { skip, take } = toSkipTake(q.page, q.limit);
  const { items, total, unreadCount } = await repo.findPageForUser(
    actor.id,
    Boolean(q.unread_only),
    skip,
    take,
  );
  return {
    data: items.map(toResponse),
    meta: { ...toMeta(q.page, q.limit, total), unread_count: unreadCount },
  };
}

export async function markRead(actor: AuthUser, id: string) {
  const existing = await repo.findForUser(id, actor.id);
  if (!existing) throw notFound('Notifikasi tidak ditemukan');

  const updated = existing.readAt ? existing : await repo.markReadById(existing.id);
  return toResponse(updated);
}

export async function markAllRead(actor: AuthUser) {
  const updatedCount = await repo.markAllReadForUser(actor.id);
  return { updated_count: updatedCount };
}