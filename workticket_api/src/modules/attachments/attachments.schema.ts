import { z } from 'zod';

export const attachmentKindEnum = z.enum(['before', 'after', 'document']);

export const uploadAttachmentSchema = z.object({
  kind: attachmentKindEnum.default('document'),
});

export type AttachmentKind = z.infer<typeof attachmentKindEnum>;
export type UploadAttachmentInput = z.infer<typeof uploadAttachmentSchema>;