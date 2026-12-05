import type { Prisma } from "../../../generated/prisma/client";
import { prisma } from "../../config/prisma";
import type { TicketStatus } from "./state-machine";
import * as notificationsService from "../notifications/notifications.service";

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
  attachments: {
    where: { deletedAt: null },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    include: {
      uploadedBy: { select: { id: true, fullName: true, role: true } },
    },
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

/** Eligible technicians for assignment: must have the 'technician' role, be active, and belong to the ticket's vendor. */
export function findAssignableTechnician(id: string, vendorId: string) {
  return prisma.user.findFirst({
    where: { id, role: "technician", isActive: true, vendorId },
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
    const pendingPush = await notificationsService.notifyTicketCreatedInTx(tx, {
      ticketId: ticket.id,
      ticketNumber: ticket.ticketNumber,
      vendorId: ticket.vendorId,
      actorId,
    });
    return { ticketId: ticket.id, pendingPush };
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

/**
 * Assigns a technician, updates the status to 'assigned', and adds a history entry—all within a single transaction.
 * The `version` and `status` criteria are verified against the database (rather than just in the code),
 * ensuring that two simultaneous requests cannot both succeed. Returns `false` if the criteria are no longer met.
 */
export function assign(args: {
  ticketId: string;
  ticketNumber: string;
  expectedVersion: number;
  fromStatus: TicketStatus;
  technicianId: string;
  actorId: string;
  note: string | null;
}): Promise<{ ok: boolean; pendingPush: notificationsService.PendingPush[] }> {
  return prisma.$transaction(async (tx) => {
    const result = await tx.ticket.updateMany({
      where: {
        id: args.ticketId,
        version: args.expectedVersion,
        status: args.fromStatus,
        deletedAt: null,
      },
      data: {
        assignedToId: args.technicianId,
        status: "assigned",
        version: { increment: 1 },
      },
    });
    if (result.count === 0) return { ok: false, pendingPush: [] };

    await tx.ticketStatusHistory.create({
      data: {
        ticketId: args.ticketId,
        fromStatus: args.fromStatus,
        toStatus: "assigned",
        changedById: args.actorId,
        note: args.note,
      },
    });

    const pendingPush = await notificationsService.notifyTicketAssignedInTx(
      tx,
      {
        ticketId: args.ticketId,
        ticketNumber: args.ticketNumber,
        technicianId: args.technicianId,
        actorId: args.actorId,
      },
    );
    return { ok: true, pendingPush };
  });
}

/** Updates the status and a history row in a single transaction (same rules as for 'assign'). */
export function changeStatus(args: {
  ticketId: string;
  ticketNumber: string;
  createdById: string;
  vendorId: string | null;
  assignedToId: string | null;
  expectedVersion: number;
  from: TicketStatus;
  to: TicketStatus;
  actorId: string;
  note: string | null;
}): Promise<{ ok: boolean; pendingPush: notificationsService.PendingPush[] }> {
  return prisma.$transaction(async (tx) => {
    const result = await tx.ticket.updateMany({
      where: {
        id: args.ticketId,
        version: args.expectedVersion,
        status: args.from,
        deletedAt: null,
      },
      data: { status: args.to, version: { increment: 1 } },
    });
    if (result.count === 0) return { ok: false, pendingPush: [] };

    await tx.ticketStatusHistory.create({
      data: {
        ticketId: args.ticketId,
        fromStatus: args.from,
        toStatus: args.to,
        changedById: args.actorId,
        note: args.note,
      },
    });

    const pendingPush = await notificationsService.notifyStatusChangedInTx(tx, {
      ticketId: args.ticketId,
      ticketNumber: args.ticketNumber,
      toStatus: args.to,
      createdById: args.createdById,
      vendorId: args.vendorId,
      assignedToId: args.assignedToId,
      actorId: args.actorId,
    });
    return { ok: true, pendingPush };
  });
}

/** Calculates the number of active attachments of type `after` on a ticket. */
export function countAfterAttachments(ticketId: string): Promise<number> {
  return prisma.attachment.count({
    where: { ticketId, kind: "after", deletedAt: null },
  });
}
