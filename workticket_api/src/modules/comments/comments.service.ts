// Anyone who is allowed to view tickets (see ticketScope) is allowed to read and write comments.
// Completed or canceled tickets are read-only, including new comments.
import { AppError, ErrorCode, notFound } from "../../errors";
import { toMeta, toSkipTake } from "../../schemas";
import { ticketScope } from "../auth/scope";
import type { AuthUser } from "../auth/tokens";
import { FINAL_STATUSES } from "../tickets/state-machine";
import * as ticketsRepo from "../tickets/tickets.repository";
import * as repo from "./comments.repository";
import * as notificationsService from "../notifications/notifications.service";
import type { CreateCommentInput, ListCommentsQuery } from "./comments.schema";

type CommentRow = Awaited<ReturnType<typeof repo.create>>;

function toResponse(c: CommentRow) {
  return {
    id: c.id,
    ticket_id: c.ticketId,
    user: { id: c.user.id, full_name: c.user.fullName, role: c.user.role },
    body: c.body,
    created_at: c.createdAt,
    updated_at: c.updatedAt,
  };
}

/** Tickets that the user is allowed to access; out of scope answered 404. */
async function accessibleTicket(actor: AuthUser, ticketId: string) {
  const ticket = await ticketsRepo.findBasic({
    AND: [{ id: ticketId }, ticketScope(actor)],
  });
  if (!ticket) throw notFound("Tiket tidak ditemukan");
  return ticket;
}

export async function list(
  actor: AuthUser,
  ticketId: string,
  q: ListCommentsQuery,
) {
  await accessibleTicket(actor, ticketId);
  const { skip, take } = toSkipTake(q.page, q.limit);
  const { items, total } = await repo.findPage(ticketId, skip, take);
  return { data: items.map(toResponse), meta: toMeta(q.page, q.limit, total) };
}

export async function create(
  actor: AuthUser,
  ticketId: string,
  input: CreateCommentInput,
) {
  const ticket = await accessibleTicket(actor, ticketId);
  if (FINAL_STATUSES.includes(ticket.status)) {
    throw new AppError(
      422,
      ErrorCode.TICKET_READ_ONLY,
      "Tiket yang sudah selesai atau dibatalkan tidak dapat diubah",
    );
  }
  const { comment, pendingPush } = await repo.createWithNotification({
    ticketId,
    ticketNumber: ticket.ticketNumber,
    createdById: ticket.createdById,
    vendorId: ticket.vendorId,
    assignedToId: ticket.assignedToId,
    userId: actor.id,
    body: input.body,
  });
  await notificationsService.dispatchPush(pendingPush);
  return toResponse(comment);
}
