import { prisma } from '../../config/prisma';
import type { AttachmentKind } from './attachments.schema';

const attachmentInclude = {
  uploadedBy: { select: { id: true, fullName: true, role: true } },
};

export function create(data: {
  ticketId: string;
  uploadedById: string;
  fileKey: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  kind: AttachmentKind;
}) {
  return prisma.attachment.create({
    data,
    include: attachmentInclude,
  });
}

export function findByIdWithTicket(id: string) {
  return prisma.attachment.findFirst({
    where: { id, deletedAt: null, ticket: { deletedAt: null } },
    include: {
      ticket: {
        select: { id: true, vendorId: true, assignedToId: true, status: true },
      },
    },
  });
}

export async function softDelete(id: string): Promise<boolean> {
  const result = await prisma.attachment.updateMany({
    where: { id, deletedAt: null },
    data: { deletedAt: new Date() },
  });
  return result.count > 0;
}