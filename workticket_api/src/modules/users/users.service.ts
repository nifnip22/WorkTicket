// Account management business rules:
//  - admin    : manages all accounts; can create accounts with any role
//  - vendor   : manages only technicians within their own vendor organization; can only create technician accounts
//  - technician: has no access (blocked in routes)
import type { Prisma } from '../../../generated/prisma/client';
import { AppError } from '../../errors';
import { hashPassword } from '../auth/password';
import { userScope } from '../auth/scope';
import type { AuthUser } from '../auth/tokens';
import * as repo from './users.repository';
import type { CreateUserInput, ListUsersQuery, UpdateUserInput } from './users.schema';

type PublicUser = NonNullable<Awaited<ReturnType<typeof repo.findOne>>>;

function toResponse(u: PublicUser) {
  return {
    id: u.id,
    email: u.email,
    full_name: u.fullName,
    phone: u.phone,
    role: u.role,
    vendor_id: u.vendorId,
    is_active: u.isActive,
    last_login_at: u.lastLoginAt,
    created_at: u.createdAt,
    updated_at: u.updatedAt,
  };
}

const notFound = () => new AppError(404, 'NOT_FOUND', 'Pengguna tidak ditemukan');

function fieldError(field: string, message: string) {
  return new AppError(400, 'VALIDATION_ERROR', 'Data yang dikirim tidak valid', [{ field, message }]);
}

export async function list(actor: AuthUser, q: ListUsersQuery) {
  const filters: Prisma.UserWhereInput = {
    ...(q.role ? { role: q.role } : {}),
    ...(q.vendor_id ? { vendorId: q.vendor_id } : {}),
    ...(q.is_active !== undefined ? { isActive: q.is_active } : {}),
    ...(q.q
      ? {
          OR: [
            { email: { contains: q.q, mode: 'insensitive' } },
            { fullName: { contains: q.q, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  // Role scopes are combined using AND, so filters from the client cannot broaden them.
  const where: Prisma.UserWhereInput = { AND: [userScope(actor), filters] };
  const { items, total } = await repo.findPage(where, (q.page - 1) * q.limit, q.limit);

  return { data: items.map(toResponse), meta: { page: q.page, limit: q.limit, total } };
}

export async function getById(actor: AuthUser, id: string) {
  const user = await repo.findOne({ AND: [{ id }, userScope(actor)] });
  if (!user) throw notFound();
  return toResponse(user);
}

export async function create(actor: AuthUser, input: CreateUserInput) {
  let vendorId: string | null;

  if (actor.role === 'vendor') {
    if (!actor.vendorId) {
      throw new AppError(403, 'FORBIDDEN', 'Akun vendor Anda belum terhubung ke vendor');
    }
    if (input.role !== 'technician') {
      throw new AppError(403, 'FORBIDDEN', 'Vendor hanya dapat membuat akun teknisi');
    }
    if (input.vendor_id && input.vendor_id !== actor.vendorId) {
      throw new AppError(403, 'FORBIDDEN', 'Anda hanya dapat membuat akun di vendor Anda sendiri');
    }
    vendorId = actor.vendorId;
  } else if (input.role === 'admin') {
    if (input.vendor_id) throw fieldError('vendor_id', 'Akun admin tidak boleh memiliki vendor_id');
    vendorId = null;
  } else {
    if (!input.vendor_id) throw fieldError('vendor_id', 'vendor_id wajib untuk role vendor dan technician');
    const vendor = await repo.findActiveVendor(input.vendor_id);
    if (!vendor) throw new AppError(422, 'VENDOR_NOT_FOUND', 'Vendor tidak ditemukan atau nonaktif');
    vendorId = vendor.id;
  }

  const emailTaken = () => new AppError(409, 'EMAIL_ALREADY_USED', 'Email sudah terdaftar');
  if (await repo.emailExists(input.email)) throw emailTaken();

  try {
    const user = await repo.create({
      email: input.email,
      passwordHash: await hashPassword(input.password),
      fullName: input.full_name,
      phone: input.phone ?? null,
      role: input.role,
      vendorId,
    });
    return toResponse(user);
  } catch (err) {
    if ((err as { code?: string }).code === 'P2002') throw emailTaken();
    throw err;
  }
}

export async function update(actor: AuthUser, id: string, input: UpdateUserInput) {
  const target = await repo.findOne({ AND: [{ id }, userScope(actor)] });
  if (!target) throw notFound();

  if (input.is_active === false && target.id === actor.id) {
    throw new AppError(422, 'CANNOT_DEACTIVATE_SELF', 'Anda tidak dapat menonaktifkan akun sendiri');
  }

  const data: Prisma.UserUncheckedUpdateInput = {
    ...(input.full_name !== undefined ? { fullName: input.full_name } : {}),
    ...(input.phone !== undefined ? { phone: input.phone } : {}),
    ...(input.is_active !== undefined ? { isActive: input.is_active } : {}),
    ...(input.password !== undefined ? { passwordHash: await hashPassword(input.password) } : {}),
  };

  // Change your password or deactivate your account: all old sessions must be terminated.
  const revokeSessions = input.password !== undefined || input.is_active === false;

  return toResponse(await repo.update(id, data, revokeSessions));
}