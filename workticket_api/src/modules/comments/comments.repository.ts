import type { Prisma } from '../../../generated/prisma/client';
import { prisma } from '../../config/prisma';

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