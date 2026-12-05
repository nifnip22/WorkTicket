import type { Request, Response } from 'express';
import type { SyncPullQuery, SyncPushInput } from './sync.schema';
import * as service from './sync.service';

export async function pull(req: Request, res: Response) {
  const query = res.locals.query as SyncPullQuery;
  const data = await service.pull(req.user!, query);
  res.status(200).json({ data });
}

export async function push(req: Request, res: Response) {
  const data = await service.push(req.user!, req.body as SyncPushInput);
  res.status(200).json({ data });
}