import type { Prisma } from '../../../generated/prisma/client';
import { prisma } from '../../config/prisma';

export type DbClient = Prisma.TransactionClient;

export function findActiveVendorUserIds(tx: DbClient, vendorId: string): Promise<string[]> {
  return tx.user
    .findMany({
      where: { vendorId, role: 'vendor', isActive: true },
      select: { id: true },
    })
    .then((rows) => rows.map((r) => r.id));
}

export function createManyInTx(
  tx: DbClient,
  rows: {
    id: string;
    userId: string;
    type: string;
    title: string;
    body: string;
    data: { type: string; ticket_id: string; notification_id: string };
  }[],
) {
  if (rows.length === 0) return Promise.resolve();
  return tx.notification.createMany({ data: rows });
}

export async function findPageForUser(
  userId: string,
  unreadOnly: boolean,
  skip: number,
  take: number,
) {
  const where: Prisma.NotificationWhereInput = {
    userId,
    deletedAt: null,
    ...(unreadOnly ? { readAt: null } : {}),
  };

  const [items, total, unreadCount] = await prisma.$transaction([
    prisma.notification.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      skip,
      take,
    }),
    prisma.notification.count({ where }),
    prisma.notification.count({ where: { userId, deletedAt: null, readAt: null } }),
  ]);

  return { items, total, unreadCount };
}

export function findForUser(id: string, userId: string) {
  return prisma.notification.findFirst({
    where: { id, userId, deletedAt: null },
  });
}

export function markReadById(id: string) {
  return prisma.notification.update({
    where: { id },
    data: { readAt: new Date() },
  });
}

export async function markAllReadForUser(userId: string): Promise<number> {
  const res = await prisma.notification.updateMany({
    where: { userId, deletedAt: null, readAt: null },
    data: { readAt: new Date() },
  });
  return res.count;
}