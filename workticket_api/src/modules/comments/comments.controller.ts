import type { Request, Response } from 'express';
import type { CreateCommentInput, ListCommentsQuery } from './comments.schema';
import * as service from './comments.service';

// The route is registered in tickets.routes.ts (/tickets/:id/comments).

export async function list(req: Request, res: Response) {
  const { id } = res.locals.params as { id: string };
  res.status(200).json(await service.list(req.user!, id, res.locals.query as ListCommentsQuery));
}

export async function create(req: Request, res: Response) {
  const { id } = res.locals.params as { id: string };
  res.status(201).json({ data: await service.create(req.user!, id, req.body as CreateCommentInput) });
}