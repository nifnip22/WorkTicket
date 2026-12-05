// Ticket business rules: register, create, view details, modify data, assign a technician, and change status.
// Comments are handled in the comments module;
import type { Prisma } from "../../../generated/prisma/client";
import * as notificationsService from "../notifications/notifications.service";
import {
  AppError,
  ErrorCode,
  forbidden,
  invalidTransition,
  notFound,
  validationError,
  versionConflict,
} from "../../errors";
import { toMeta, toSkipTake } from "../../schemas";
import { ticketScope } from "../auth/scope";
import type { AuthUser } from "../auth/tokens";
import {
  FINAL_STATUSES,
  allowedTransitions,
  canAssign,
  findRule,
} from "./state-machine";
import * as repo from "./tickets.repository";
import type {
  AssignTicketInput,
  CreateTicketInput,
  ListTicketsQuery,
  TransitionTicketInput,
  UpdateTicketInput,
} from "./tickets.schema";

type ListRow = Awaited<ReturnType<typeof repo.findPage>>["items"][number];
type DetailRow = NonNullable<Awaited<ReturnType<typeof repo.findDetail>>>;

function toListItem(t: ListRow) {
  return {
    id: t.id,
    ticket_number: t.ticketNumber,
    title: t.title,
    category: t.category,
    priority: t.priority,
    status: t.status,
    location_text: t.locationText,
    due_at: t.dueAt,
    created_by: t.createdById,
    vendor_id: t.vendorId,
    assigned_to: t.assignedToId,
    vendor: t.vendor ? { id: t.vendor.id, name: t.vendor.name } : null,
    assignee: t.assignedTo
      ? { id: t.assignedTo.id, full_name: t.assignedTo.fullName }
      : null,
    version: t.version,
    created_at: t.createdAt,
    updated_at: t.updatedAt,
  };
}

// allowed_transitions and can_assign help the application display the appropriate buttons
// for this user. The server still re-validates every request.
function toDetail(t: DetailRow, actor: AuthUser) {
  return {
    ...toListItem(t),
    description: t.description,
    allowed_transitions: allowedTransitions(t.status, actor.role).map(
      (rule) => rule.to,
    ),
    can_assign: actor.role === "vendor" && canAssign(t.status),
    status_history: t.statusHistory.map((h) => ({
      id: h.id,
      from_status: h.fromStatus,
      to_status: h.toStatus,
      changed_by: { id: h.changedBy.id, full_name: h.changedBy.fullName },
      note: h.note,
      created_at: h.createdAt,
    })),
    attachments: t.attachments.map((a) => ({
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
    })),
  };
}

const ticketNotFound = () => notFound("Tiket tidak ditemukan");
const vendorNotFound = () =>
  new AppError(
    422,
    ErrorCode.VENDOR_NOT_FOUND,
    "Vendor tidak ditemukan atau nonaktif",
  );
const readOnly = () =>
  new AppError(
    422,
    ErrorCode.TICKET_READ_ONLY,
    "Tiket yang sudah selesai atau dibatalkan tidak dapat diubah",
  );

/** Lost the race or version is outdated: fetch the latest version and report the conflict. */
async function conflictFor(id: string, fallbackVersion: number) {
  const latest = await repo.findBasic({ id });
  return versionConflict(latest?.version ?? fallbackVersion);
}

export async function list(actor: AuthUser, q: ListTicketsQuery) {
  const filters: Prisma.TicketWhereInput = {
    ...(q.status ? { status: q.status } : {}),
    ...(q.priority ? { priority: q.priority } : {}),
    ...(q.q
      ? {
          OR: [
            { title: { contains: q.q, mode: "insensitive" } },
            { ticketNumber: { contains: q.q, mode: "insensitive" } },
            { description: { contains: q.q, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const where: Prisma.TicketWhereInput = { AND: [ticketScope(actor), filters] };
  const { skip, take } = toSkipTake(q.page, q.limit);
  const { items, total } = await repo.findPage(where, skip, take);

  return { data: items.map(toListItem), meta: toMeta(q.page, q.limit, total) };
}

export async function getById(actor: AuthUser, id: string) {
  const ticket = await repo.findDetail({ AND: [{ id }, ticketScope(actor)] });
  if (!ticket) throw ticketNotFound();
  return toDetail(ticket, actor);
}

export async function create(actor: AuthUser, input: CreateTicketInput) {
  const vendor = await repo.findActiveVendor(input.vendor_id);
  if (!vendor) throw vendorNotFound();

  const { ticketId, pendingPush } = await repo.createWithHistory(
    {
      title: input.title,
      description: input.description ?? null,
      category: input.category ?? null,
      priority: input.priority,
      locationText: input.location_text ?? null,
      dueAt: input.due_at ?? null,
      createdById: actor.id,
      vendorId: vendor.id,
    },
    actor.id,
  );
  await notificationsService.dispatchPush(pendingPush);
  return getById(actor, ticketId);
}

export async function update(
  actor: AuthUser,
  id: string,
  input: UpdateTicketInput,
) {
  const ticket = await repo.findBasic({ AND: [{ id }, ticketScope(actor)] });
  if (!ticket) throw ticketNotFound();

  if (FINAL_STATUSES.includes(ticket.status)) throw readOnly();
  if (input.version !== ticket.version) throw versionConflict(ticket.version);

  if (input.vendor_id !== undefined && input.vendor_id !== ticket.vendorId) {
    if (ticket.status !== "open") {
      throw new AppError(
        422,
        ErrorCode.VENDOR_CHANGE_NOT_ALLOWED,
        "Vendor hanya dapat diganti selama tiket masih berstatus open",
      );
    }
    if (!(await repo.findActiveVendor(input.vendor_id))) throw vendorNotFound();
  }

  const data: Prisma.TicketUncheckedUpdateManyInput = {
    ...(input.title !== undefined ? { title: input.title } : {}),
    ...(input.description !== undefined
      ? { description: input.description }
      : {}),
    ...(input.category !== undefined ? { category: input.category } : {}),
    ...(input.priority !== undefined ? { priority: input.priority } : {}),
    ...(input.location_text !== undefined
      ? { locationText: input.location_text }
      : {}),
    ...(input.due_at !== undefined ? { dueAt: input.due_at } : {}),
    ...(input.vendor_id !== undefined ? { vendorId: input.vendor_id } : {}),
  };

  const changed = await repo.updateWithVersion(id, input.version, data);
  if (changed === 0) throw await conflictFor(id, ticket.version);
  return getById(actor, id);
}

/** The vendor assigns (or replaces) a technician. Status: open -> assigned. */
export async function assign(
  actor: AuthUser,
  id: string,
  input: AssignTicketInput,
) {
  const ticket = await repo.findBasic({ AND: [{ id }, ticketScope(actor)] });
  if (!ticket) throw ticketNotFound();

  if (!canAssign(ticket.status)) {
    throw invalidTransition(
      ticket.status,
      "assigned",
      "Teknisi hanya dapat ditugaskan saat tiket berstatus open atau assigned",
    );
  }
  if (input.version !== ticket.version) throw versionConflict(ticket.version);
  if (!ticket.vendorId) throw vendorNotFound();

  const technician = await repo.findAssignableTechnician(
    input.technician_id,
    ticket.vendorId,
  );
  if (!technician) {
    throw new AppError(
      422,
      ErrorCode.INVALID_TECHNICIAN,
      "Teknisi tidak ditemukan, nonaktif, atau bukan milik vendor tiket ini",
    );
  }

  const { ok, pendingPush } = await repo.assign({
    ticketId: id,
    ticketNumber: ticket.ticketNumber,
    expectedVersion: input.version,
    fromStatus: ticket.status,
    technicianId: technician.id,
    actorId: actor.id,
    note: ticket.status === "assigned" ? "Teknisi diganti" : null,
  });
  if (!ok) throw await conflictFor(id, ticket.version);
  await notificationsService.dispatchPush(pendingPush);
  return getById(actor, id);
}

/** State transitions according to the state machine (state-machine.ts). */
export async function transition(
  actor: AuthUser,
  id: string,
  input: TransitionTicketInput,
) {
  const ticket = await repo.findBasic({ AND: [{ id }, ticketScope(actor)] });
  if (!ticket) throw ticketNotFound();

  if (FINAL_STATUSES.includes(ticket.status)) throw readOnly();
  if (input.to === "assigned") {
    throw invalidTransition(
      ticket.status,
      "assigned",
      "Gunakan POST /tickets/{id}/assign untuk menugaskan teknisi",
    );
  }

  const rule = findRule(ticket.status, input.to);
  if (!rule) throw invalidTransition(ticket.status, input.to);
  if (!rule.roles.includes(actor.role)) {
    throw forbidden("Peran Anda tidak boleh melakukan perubahan status ini");
  }
  if (rule.noteRequired && !input.note) {
    throw validationError([
      {
        field: "note",
        message: "Catatan wajib diisi untuk perubahan status ini",
      },
    ]);
  }
  if (rule.requiresAfterAttachment) {
    const afterCount = await repo.countAfterAttachments(id);
    if (afterCount === 0) {
      throw new AppError(
        422,
        ErrorCode.AFTER_ATTACHMENT_REQUIRED,
        "Minimal satu lampiran berjenis after wajib diunggah sebelum mengajukan review",
      );
    }
  }
  if (input.version !== ticket.version) throw versionConflict(ticket.version);

  const { ok, pendingPush } = await repo.changeStatus({
    ticketId: id,
    ticketNumber: ticket.ticketNumber,
    createdById: ticket.createdById,
    vendorId: ticket.vendorId,
    assignedToId: ticket.assignedToId,
    expectedVersion: input.version,
    from: ticket.status,
    to: input.to,
    actorId: actor.id,
    note: input.note ?? null,
  });
  if (!ok) throw await conflictFor(id, ticket.version);
  await notificationsService.dispatchPush(pendingPush);
  return getById(actor, id);
}
