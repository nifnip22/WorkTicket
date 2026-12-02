import type { Prisma } from '../../../generated/prisma/client';
import { prisma } from '../../config/prisma';

export async function findPage(where: Prisma.VendorWhereInput, skip: number, take: number) {
  const [items, total] = await prisma.$transaction([
    prisma.vendor.findMany({ where, orderBy: [{ name: 'asc' }, { id: 'asc' }], skip, take }),
    prisma.vendor.count({ where }),
  ]);
  return { items, total };
}

export function findById(id: string) {
  return prisma.vendor.findUnique({ where: { id } });
}

export function create(data: Prisma.VendorCreateInput) {
  return prisma.vendor.create({ data });
}

export function update(id: string, data: Prisma.VendorUpdateInput) {
  return prisma.vendor.update({ where: { id }, data });
}