import type { Request, Response } from 'express';
import type { CreateVendorInput, ListVendorsQuery, UpdateVendorInput } from './vendors.schema';
import * as service from './vendors.service';

export async function list(_req: Request, res: Response) {
  res.status(200).json(await service.list(res.locals.query as ListVendorsQuery));
}

export async function getById(_req: Request, res: Response) {
  const { id } = res.locals.params as { id: string };
  res.status(200).json({ data: await service.getById(id) });
}

export async function create(req: Request, res: Response) {
  res.status(201).json({ data: await service.create(req.body as CreateVendorInput) });
}

export async function update(req: Request, res: Response) {
  const { id } = res.locals.params as { id: string };
  res.status(200).json({ data: await service.update(id, req.body as UpdateVendorInput) });
}