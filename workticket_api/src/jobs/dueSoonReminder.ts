import { randomUUID } from "node:crypto";
import cron from "node-cron";
import { env } from "../config/env";
import { logger } from "../config/logger";
import { prisma } from "../config/prisma";
import {
  dispatchPush,
  type PendingPush,
} from "../modules/notifications/notifications.service";

const REMINDER_WINDOW_MS = 24 * 60 * 60 * 1000; // 24 hours before due_at
let isRunning = false;

/**
 * Finds active tickets assigned to a technician that are due within the next 24 hours,
 * then creates a `due_soon` notification (only if one has not already been sent for that technician + ticket combination).
 */
export async function runDueSoonReminder(now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() + REMINDER_WINDOW_MS);

  const candidates = await prisma.ticket.findMany({
    where: {
      deletedAt: null,
      assignedToId: { not: null },
      status: { in: ["assigned", "in_progress", "rejected"] },
      dueAt: { gt: now, lte: cutoff },
    },
    select: {
      id: true,
      ticketNumber: true,
      assignedToId: true,
      dueAt: true,
    },
  });

  if (candidates.length === 0) return 0;

  const userIds = Array.from(new Set(candidates.map((t) => t.assignedToId!)));
  const existing = await prisma.notification.findMany({
    where: {
      type: "due_soon",
      userId: { in: userIds },
      deletedAt: null,
    },
    select: { userId: true, data: true },
  });

  const alreadySent = new Set<string>();
  for (const row of existing) {
    const ticketId = (row.data as { ticket_id?: string } | null)?.ticket_id;
    if (ticketId) alreadySent.add(`${row.userId}:${ticketId}`);
  }

  const pending: PendingPush[] = [];
  for (const ticket of candidates) {
    const userId = ticket.assignedToId!;
    if (alreadySent.has(`${userId}:${ticket.id}`)) continue;

    alreadySent.add(`${userId}:${ticket.id}`);
    pending.push({
      notificationId: randomUUID(),
      userId,
      type: "due_soon",
      title: "Pengingat Jatuh Tempo",
      body: `Tiket ${ticket.ticketNumber} mendekati batas waktu pengerjaan`,
      ticketId: ticket.id,
    });
  }

  if (pending.length === 0) return 0;

  await prisma.notification.createMany({
    data: pending.map((p) => ({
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
  });

  await dispatchPush(pending);
  return pending.length;
}

export function startDueSoonReminderJob() {
  if (env.NODE_ENV === "test") return null;

  return cron.schedule("*/15 * * * *", async () => {
    if (isRunning) return;
    isRunning = true;
    try {
      const sent = await runDueSoonReminder();
      if (sent > 0)
        logger.info(
          { sent },
          "Job dueSoonReminder mengirim pengingat jatuh tempo",
        );
    } catch (err) {
      logger.error({ err }, "Job dueSoonReminder gagal dijalankan");
    } finally {
      isRunning = false;
    }
  });
}
