import type { Request, Response } from 'express';
import type { RegisterDeviceInput } from './devices.schema';
import * as service from './devices.service';

export async function register(req: Request, res: Response) {
  const data = await service.register(req.user!, req.body as RegisterDeviceInput);
  res.status(200).json({ data });
}