import type { Prisma } from "../../../generated/prisma/client";
import { prisma } from "../../config/prisma";

const listInclude = {
  vendor: { select: { id: true, name: true } },
  assignedTo: { select: { id: true, fullName: true } },
} satisfies Prisma.TicketInclude;

const detailInclude = {
  ...listInclude,
  statusHistory: {
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    include: { changedBy: { select: { id: true, fullName: true } } },
  },
} satisfies Prisma.TicketInclude;

export async function findPage(
  where: Prisma.TicketWhereInput,
  skip: number,
  take: number,
) {
  const [items, total] = await prisma.$transaction([
    prisma.ticket.findMany({
      where,
      include: listInclude,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      skip,
      take,
    }),
    prisma.ticket.count({ where }),
  ]);
  return { items, total };
}

export function findDetail(where: Prisma.TicketWhereInput) {
  return prisma.ticket.findFirst({ where, include: detailInclude });
}

/** Without relations: for rule validation before modifying data. */
export function findBasic(where: Prisma.TicketWhereInput) {
  return prisma.ticket.findFirst({ where });
}

export function findActiveVendor(id: string) {
  return prisma.vendor.findFirst({
    where: { id, isActive: true },
    select: { id: true },
  });
}

/** Create a ticket and the first history entry (null -> open) in a single transaction. */
export function createWithHistory(
  data: Prisma.TicketUncheckedCreateInput,
  actorId: string,
) {
  return prisma.$transaction(async (tx) => {
    const ticket = await tx.ticket.create({ data });
    await tx.ticketStatusHistory.create({
      data: {
        ticketId: ticket.id,
        fromStatus: null,
        toStatus: "open",
        changedById: actorId,
      },
    });
    return ticket.id;
  });
}

/**
 * Update using optimistic locking: succeeds only if the `version` in the database still matches
 * the `expectedVersion`, with the version automatically incremented by one. Returns the number of rows modified
 * (0 indicates that the version has already changed or the ticket does not exist).
 */
export async function updateWithVersion(
  id: string,
  expectedVersion: number,
  data: Prisma.TicketUncheckedUpdateManyInput,
): Promise<number> {
  const result = await prisma.ticket.updateMany({
    where: { id, version: expectedVersion, deletedAt: null },
    data: { ...data, version: { increment: 1 } },
  });
  return result.count;
}
