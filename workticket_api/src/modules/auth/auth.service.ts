import { AppError } from '../../errors';
import { hashPassword, verifyPassword } from './password';
import * as devicesService from '../devices/devices.service';
import * as repo from './auth.repository';
import type { LoginInput } from './auth.schema';
import {
  hashRefreshToken,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  type Role,
} from './tokens';

function toUserResponse(u: {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  role: Role;
  vendorId: string | null;
}) {
  return {
    id: u.id,
    email: u.email,
    full_name: u.fullName,
    phone: u.phone,
    role: u.role,
    vendor_id: u.vendorId,
  };
}

const invalidCredentials = () =>
  new AppError(401, 'INVALID_CREDENTIALS', 'Email atau password salah');
const invalidRefresh = () =>
  new AppError(401, 'INVALID_REFRESH_TOKEN', 'Sesi tidak valid, silakan login ulang');

let dummyHash: Promise<string> | undefined;
const getDummyHash = () => (dummyHash ??= hashPassword('password-pura-pura'));

export async function login(input: LoginInput, deviceInfo: string | null) {
  const user = await repo.findUserByEmail(input.email);

  const passwordOk = await verifyPassword(input.password, user?.passwordHash ?? (await getDummyHash()));
  
  if (!user || !passwordOk || !user.isActive) throw invalidCredentials();

  const accessToken = await signAccessToken({ id: user.id, role: user.role, vendorId: user.vendorId });
  const refresh = await signRefreshToken(user.id);
  await repo.createRefreshToken({
    userId: user.id,
    tokenHash: hashRefreshToken(refresh.token),
    expiresAt: refresh.expiresAt,
    deviceInfo,
  });
  await repo.touchLastLogin(user.id);

  return { access_token: accessToken, refresh_token: refresh.token, user: toUserResponse(user) };
}

export async function refresh(refreshToken: string) {
  let claims: { userId: string; jti: string };
  try {
    claims = await verifyRefreshToken(refreshToken);
  } catch {
    throw invalidRefresh();
  }

  const record = await repo.findRefreshTokenByHash(hashRefreshToken(refreshToken));
  if (!record || record.userId !== claims.userId) throw invalidRefresh();

  if (record.revokedAt) {
    await repo.revokeAllRefreshTokensForUser(record.userId);
    throw invalidRefresh();
  }
  if (record.expiresAt <= new Date()) throw invalidRefresh();

  const user = await repo.findUserById(record.userId);
  if (!user || !user.isActive) {
    await repo.revokeAllRefreshTokensForUser(record.userId);
    throw invalidRefresh();
  }

  const next = await signRefreshToken(user.id);
  const rotated = await repo.rotateRefreshToken({
    oldId: record.id,
    userId: user.id,
    newTokenHash: hashRefreshToken(next.token),
    newExpiresAt: next.expiresAt,
    deviceInfo: record.deviceInfo,
  });
  if (!rotated) {
    await repo.revokeAllRefreshTokensForUser(user.id);
    throw invalidRefresh();
  }

  const accessToken = await signAccessToken({ id: user.id, role: user.role, vendorId: user.vendorId });
  return { access_token: accessToken, refresh_token: next.token };
}

export async function logout(userId: string, refreshToken: string, fcmToken?: string,): Promise<void> {
  await repo.revokeRefreshToken(userId, hashRefreshToken(refreshToken));
  await devicesService.removeOnLogout(userId, fcmToken);
}

export async function me(userId: string) {
  const user = await repo.findUserById(userId);
  if (!user || !user.isActive) {
    throw new AppError(401, 'UNAUTHORIZED', 'Akun tidak ditemukan atau nonaktif');
  }
  return {
    ...toUserResponse(user),
    vendor: user.vendor ? { id: user.vendor.id, name: user.vendor.name } : null,
  };
}