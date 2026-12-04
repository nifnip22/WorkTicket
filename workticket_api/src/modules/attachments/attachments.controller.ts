import type { Request, Response } from 'express';
import type { UploadAttachmentInput } from './attachments.schema';
import * as service from './attachments.service';

function buildContentDisposition(fileName: string): string {
  const asciiFallback = fileName.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_');
  const encoded = encodeURIComponent(fileName);
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

export async function upload(req: Request, res: Response) {
  const { id } = res.locals.params as { id: string };
  const { kind } = req.body as UploadAttachmentInput;
  const data = await service.upload(req.user!, id, req.file, kind);
  res.status(201).json({ data });
}

export async function download(req: Request, res: Response) {
  const { id } = res.locals.params as { id: string };
  const result = await service.download(req.user!, id);

  if (result.mode === 'redirect') {
    return res.redirect(302, result.url);
  }

  res.setHeader('Content-Type', result.mimeType);
  res.setHeader('Content-Length', String(result.sizeBytes));
  res.setHeader('Content-Disposition', buildContentDisposition(result.fileName));
  result.stream.on('error', (err) => {
    if (!res.headersSent) {
      res.status(500).end();
    } else {
      res.destroy(err);
    }
  });
  result.stream.pipe(res);
}

export async function remove(req: Request, res: Response) {
  const { id } = res.locals.params as { id: string };
  await service.remove(req.user!, id);
  res.status(204).send();
}