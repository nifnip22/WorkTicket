import type { Request, Response } from 'express';
import type { CreateUserInput, ListUsersQuery, UpdateUserInput } from './users.schema';
import * as service from './users.service';

export async function list(req: Request, res: Response) {
  const result = await service.list(req.user!, res.locals.query as ListUsersQuery);
  res.status(200).json(result);
}

export async function getById(req: Request, res: Response) {
  const { id } = res.locals.params as { id: string };
  const data = await service.getById(req.user!, id);
  res.status(200).json({ data });
}

export async function create(req: Request, res: Response) {
  const data = await service.create(req.user!, req.body as CreateUserInput);
  res.status(201).json({ data });
}

export async function update(req: Request, res: Response) {
  const { id } = res.locals.params as { id: string };
  const data = await service.update(req.user!, id, req.body as UpdateUserInput);
  res.status(200).json({ data });
}