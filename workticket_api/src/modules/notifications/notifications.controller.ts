import type { Request, Response } from 'express';
import type { ListNotificationsQuery } from './notifications.schema';
import * as service from './notifications.service';

export async function list(req: Request, res: Response) {
  const query = res.locals.query as ListNotificationsQuery;
  const result = await service.list(req.user!, query);
  res.status(200).json(result);
}

export async function markRead(req: Request, res: Response) {
  const { id } = res.locals.params as { id: string };
  const data = await service.markRead(req.user!, id);
  res.status(200).json({ data });
}

export async function markAllRead(req: Request, res: Response) {
  const data = await service.markAllRead(req.user!);
  res.status(200).json({ data });
}