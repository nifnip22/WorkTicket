import type { Prisma } from "../../../generated/prisma/client";
import { prisma } from "../../config/prisma";

const publicUserSelect = {
  id: true,
  email: true,
  fullName: true,
  phone: true,
  role: true,
  vendorId: true,
  isActive: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.UserSelect;

export async function findPage(
  where: Prisma.UserWhereInput,
  skip: number,
  take: number,
) {
  const [items, total] = await prisma.$transaction([
    prisma.user.findMany({
      where,
      select: publicUserSelect,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      skip,
      take,
    }),
    prisma.user.count({ where }),
  ]);
  return { items, total };
}

export function findOne(where: Prisma.UserWhereInput) {
  return prisma.user.findFirst({ where, select: publicUserSelect });
}

export async function emailExists(email: string): Promise<boolean> {
  return (await prisma.user.count({ where: { email } })) > 0;
}

export function findActiveVendor(id: string) {
  return prisma.vendor.findFirst({
    where: { id, isActive: true },
    select: { id: true },
  });
}

export function create(data: Prisma.UserUncheckedCreateInput) {
  return prisma.user.create({ data, select: publicUserSelect });
}

/**
 * Updates a user. If `revokeSessions` is true, all of the user's refresh tokens are also revoked
 * WITHIN THE SAME TRANSACTION (used when a password is changed or an account is deactivated).
 */
export function update(
  id: string,
  data: Prisma.UserUncheckedUpdateInput,
  revokeSessions: boolean,
) {
  return prisma.$transaction(async (tx) => {
    const user = await tx.user.update({
      where: { id },
      data,
      select: publicUserSelect,
    });
    if (revokeSessions) {
      await tx.refreshToken.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    return user;
  });
}
