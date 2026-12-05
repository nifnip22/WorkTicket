import type { Prisma } from "../../../generated/prisma/client";
import { prisma } from "../../config/prisma";
import type { AuthUser } from "../auth/tokens";

const MATCH_NOTHING: Prisma.TicketWhereInput = { id: { in: [] } };

/**
 * Scope for ticket ownership WITHOUT the `deletedAt: null` filter,
 * specifically to allow `GET /sync/pull?since=` to send tombstones (soft-deleted data).
 */
function ticketOwnershipScope(user: AuthUser): Prisma.TicketWhereInput {
  switch (user.role) {
    case "admin":
      return {};
    case "vendor":
      return user.vendorId ? { vendorId: user.vendorId } : MATCH_NOTHING;
    case "technician":
      return { assignedToId: user.id };
    default:
      return MATCH_NOTHING;
  }
}

export async function pullChanges(args: {
  actor: AuthUser;
  since?: Date;
  until: Date;
  limit: number;
}) {
  const ownership = ticketOwnershipScope(args.actor);
  const updatedFilter: Prisma.DateTimeFilter = args.since
    ? { gt: args.since, lte: args.until }
    : { lte: args.until };

  // During the initial sync (without `since`), exclude data that has already been deleted to keep the payload lightweight.
  const activeOnly = args.since ? {} : { deletedAt: null };
  const take = args.limit + 1;

  const [tickets, comments, attachments, notifications] =
    await prisma.$transaction([
      prisma.ticket.findMany({
        where: { AND: [ownership, activeOnly, { updatedAt: updatedFilter }] },
        orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
        take,
      }),
      prisma.ticketComment.findMany({
        where: {
          AND: [
            { ticket: ownership },
            activeOnly,
            { updatedAt: updatedFilter },
          ],
        },
        orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
        take,
      }),
      prisma.attachment.findMany({
        where: {
          AND: [
            { ticket: ownership },
            activeOnly,
            { updatedAt: updatedFilter },
          ],
        },
        orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
        take,
      }),
      prisma.notification.findMany({
        where: {
          userId: args.actor.id,
          ...activeOnly,
          updatedAt: updatedFilter,
        },
        orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
        take,
      }),
    ]);

  return { tickets, comments, attachments, notifications };
}

export function findSyncOperation(userId: string, clientOpId: string) {
  return prisma.syncOperation.findUnique({
    where: { userId_clientOpId: { userId, clientOpId } },
  });
}

export function createSyncOperation(data: {
  userId: string;
  clientOpId: string;
  type: string;
  result: "applied" | "conflict" | "rejected";
}) {
  return prisma.syncOperation.create({ data });
}
