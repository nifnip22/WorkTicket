import type { Request, Response } from 'express';
import type { CreateTicketInput, ListTicketsQuery, UpdateTicketInput } from './tickets.schema';
import * as service from './tickets.service';

// req.user is guaranteed to exist by the authenticate middleware in tickets.routes.ts.

export async function list(req: Request, res: Response) {
  res.status(200).json(await service.list(req.user!, res.locals.query as ListTicketsQuery));
}

export async function getById(req: Request, res: Response) {
  const { id } = res.locals.params as { id: string };
  res.status(200).json({ data: await service.getById(req.user!, id) });
}

export async function create(req: Request, res: Response) {
  res.status(201).json({ data: await service.create(req.user!, req.body as CreateTicketInput) });
}

export async function update(req: Request, res: Response) {
  const { id } = res.locals.params as { id: string };
  res.status(200).json({ data: await service.update(req.user!, id, req.body as UpdateTicketInput) });
}