import type { Prisma } from '../../../generated/prisma/client';
import { prisma } from '../../config/prisma';
import * as notificationsService from '../notifications/notifications.service';

const include = {
  user: { select: { id: true, fullName: true, role: true } },
} satisfies Prisma.TicketCommentInclude;

export async function findPage(ticketId: string, skip: number, take: number) {
  const where: Prisma.TicketCommentWhereInput = { ticketId, deletedAt: null };
  const [items, total] = await prisma.$transaction([
    prisma.ticketComment.findMany({
      where,
      include,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      skip,
      take,
    }),
    prisma.ticketComment.count({ where }),
  ]);
  return { items, total };
}

export function create(ticketId: string, userId: string, body: string) {
  return prisma.ticketComment.create({ data: { ticketId, userId, body }, include });
}

export function createWithNotification(args: {
  ticketId: string;
  ticketNumber: string;
  createdById: string;
  vendorId: string | null;
  assignedToId: string | null;
  userId: string;
  body: string;
}) {
  return prisma.$transaction(async (tx) => {
    const comment = await tx.ticketComment.create({
      data: {
        ticketId: args.ticketId,
        userId: args.userId,
        body: args.body,
      },
      include: {
        user: { select: { id: true, fullName: true, role: true } },
      },
    });

    const pendingPush = await notificationsService.notifyNewCommentInTx(tx, {
      ticketId: args.ticketId,
      ticketNumber: args.ticketNumber,
      createdById: args.createdById,
      vendorId: args.vendorId,
      assignedToId: args.assignedToId,
      actorId: args.userId,
    });

    return { comment, pendingPush };
  });
}