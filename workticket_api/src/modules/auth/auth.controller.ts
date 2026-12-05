import type { Request, Response } from 'express';
import type { LoginInput, LogoutInput, RefreshInput } from './auth.schema';
import * as service from './auth.service';

export async function login(req: Request, res: Response) {
  const body = req.body as LoginInput;
  const deviceInfo = body.device_info ?? req.get('user-agent')?.slice(0, 200) ?? null;
  const data = await service.login(body, deviceInfo);
  res.status(200).json({ data });
}

export async function refresh(req: Request, res: Response) {
  const { refresh_token } = req.body as RefreshInput;
  const data = await service.refresh(refresh_token);
  res.status(200).json({ data });
}

export async function logout(req: Request, res: Response) {
  const { refresh_token, fcm_token } = req.body as LogoutInput;
  await service.logout(req.user!.id, refresh_token, fcm_token);
  res.status(204).send();
}

export async function me(req: Request, res: Response) {
  const data = await service.me(req.user!.id);
  res.status(200).json({ data });
}