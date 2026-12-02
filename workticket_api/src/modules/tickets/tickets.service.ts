import type { Prisma } from '../../../generated/prisma/client';
import { AppError, ErrorCode, notFound, versionConflict } from '../../errors';
import { toMeta, toSkipTake } from '../../schemas';
import { ticketScope } from '../auth/scope';
import type { AuthUser } from '../auth/tokens';
import * as repo from './tickets.repository';
import type { CreateTicketInput, ListTicketsQuery, UpdateTicketInput } from './tickets.schema';

type ListRow = Awaited<ReturnType<typeof repo.findPage>>['items'][number];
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
    assignee: t.assignedTo ? { id: t.assignedTo.id, full_name: t.assignedTo.fullName } : null,
    version: t.version,
    created_at: t.createdAt,
    updated_at: t.updatedAt,
  };
}

function toDetail(t: DetailRow) {
  return {
    ...toListItem(t),
    description: t.description,
    status_history: t.statusHistory.map((h) => ({
      id: h.id,
      from_status: h.fromStatus,
      to_status: h.toStatus,
      changed_by: { id: h.changedBy.id, full_name: h.changedBy.fullName },
      note: h.note,
      created_at: h.createdAt,
    })),
  };
}

const ticketNotFound = () => notFound('Tiket tidak ditemukan');
const vendorNotFound = () =>
  new AppError(422, ErrorCode.VENDOR_NOT_FOUND, 'Vendor tidak ditemukan atau nonaktif');

export async function list(actor: AuthUser, q: ListTicketsQuery) {
  const filters: Prisma.TicketWhereInput = {
    ...(q.status ? { status: q.status } : {}),
    ...(q.priority ? { priority: q.priority } : {}),
    ...(q.q
      ? {
          OR: [
            { title: { contains: q.q, mode: 'insensitive' } },
            { ticketNumber: { contains: q.q, mode: 'insensitive' } },
            { description: { contains: q.q, mode: 'insensitive' } },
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
  return toDetail(ticket);
}

export async function create(actor: AuthUser, input: CreateTicketInput) {
  const vendor = await repo.findActiveVendor(input.vendor_id);
  if (!vendor) throw vendorNotFound();

  const id = await repo.createWithHistory(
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
  return getById(actor, id);
}

export async function update(actor: AuthUser, id: string, input: UpdateTicketInput) {
  const ticket = await repo.findBasic({ AND: [{ id }, ticketScope(actor)] });
  if (!ticket) throw ticketNotFound();

  if (ticket.status === 'completed' || ticket.status === 'cancelled') {
    throw new AppError(
      422,
      ErrorCode.TICKET_READ_ONLY,
      'Tiket yang sudah selesai atau dibatalkan tidak dapat diubah',
    );
  }
  if (input.version !== ticket.version) throw versionConflict(ticket.version);

  if (input.vendor_id !== undefined && input.vendor_id !== ticket.vendorId) {
    if (ticket.status !== 'open') {
      throw new AppError(
        422,
        ErrorCode.VENDOR_CHANGE_NOT_ALLOWED,
        'Vendor hanya dapat diganti selama tiket masih berstatus open',
      );
    }
    if (!(await repo.findActiveVendor(input.vendor_id))) throw vendorNotFound();
  }

  const data: Prisma.TicketUncheckedUpdateManyInput = {
    ...(input.title !== undefined ? { title: input.title } : {}),
    ...(input.description !== undefined ? { description: input.description } : {}),
    ...(input.category !== undefined ? { category: input.category } : {}),
    ...(input.priority !== undefined ? { priority: input.priority } : {}),
    ...(input.location_text !== undefined ? { locationText: input.location_text } : {}),
    ...(input.due_at !== undefined ? { dueAt: input.due_at } : {}),
    ...(input.vendor_id !== undefined ? { vendorId: input.vendor_id } : {}),
  };

  const changed = await repo.updateWithVersion(id, input.version, data);
  if (changed === 0) {
    const latest = await repo.findBasic({ id });
    throw versionConflict(latest?.version ?? ticket.version);
  }
  return getById(actor, id);
}