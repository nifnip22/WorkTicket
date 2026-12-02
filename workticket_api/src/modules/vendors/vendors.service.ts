// Vendor management (admin only; restricted in vendors.routes.ts).
// Note: deactivating a vendor does not automatically deactivate their user account.
// An inactive vendor simply cannot be selected for new tickets.
import type { Prisma } from '../../../generated/prisma/client';
import { notFound } from '../../errors';
import { toMeta, toSkipTake } from '../../schemas';
import * as repo from './vendors.repository';
import type { CreateVendorInput, ListVendorsQuery, UpdateVendorInput } from './vendors.schema';

type VendorRow = NonNullable<Awaited<ReturnType<typeof repo.findById>>>;

function toResponse(v: VendorRow) {
  return {
    id: v.id,
    name: v.name,
    contact_email: v.contactEmail,
    contact_phone: v.contactPhone,
    address: v.address,
    is_active: v.isActive,
    created_at: v.createdAt,
    updated_at: v.updatedAt,
  };
}

export async function list(q: ListVendorsQuery) {
  const where: Prisma.VendorWhereInput = {
    ...(q.is_active !== undefined ? { isActive: q.is_active } : {}),
    ...(q.q
      ? {
          OR: [
            { name: { contains: q.q, mode: 'insensitive' } },
            { contactEmail: { contains: q.q, mode: 'insensitive' } },
          ],
        }
      : {}),
  };
  const { skip, take } = toSkipTake(q.page, q.limit);
  const { items, total } = await repo.findPage(where, skip, take);
  return { data: items.map(toResponse), meta: toMeta(q.page, q.limit, total) };
}

export async function getById(id: string) {
  const vendor = await repo.findById(id);
  if (!vendor) throw notFound('Vendor tidak ditemukan');
  return toResponse(vendor);
}

export async function create(input: CreateVendorInput) {
  const vendor = await repo.create({
    name: input.name,
    contactEmail: input.contact_email ?? null,
    contactPhone: input.contact_phone ?? null,
    address: input.address ?? null,
  });
  return toResponse(vendor);
}

export async function update(id: string, input: UpdateVendorInput) {
  if (!(await repo.findById(id))) throw notFound('Vendor tidak ditemukan');

  const data: Prisma.VendorUpdateInput = {
    ...(input.name !== undefined ? { name: input.name } : {}),
    ...(input.contact_email !== undefined ? { contactEmail: input.contact_email } : {}),
    ...(input.contact_phone !== undefined ? { contactPhone: input.contact_phone } : {}),
    ...(input.address !== undefined ? { address: input.address } : {}),
    ...(input.is_active !== undefined ? { isActive: input.is_active } : {}),
  };
  return toResponse(await repo.update(id, data));
}