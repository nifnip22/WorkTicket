// Testing password.ts and tokens.ts. Run: bun test tests/unit
// (If the test runner is later switched to Jest, simply update the import line from 'bun:test'.)
import { describe, expect, test } from 'bun:test';
import { SignJWT } from 'jose';
import { env } from '../../src/config/env';
import { hashPassword, verifyPassword } from '../../src/modules/auth/password';
import {
  hashRefreshToken,
  signAccessToken,
  signRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
} from '../../src/modules/auth/tokens';

const user = {
  id: '00000000-0000-4000-8000-000000000014',
  role: 'technician' as const,
  vendorId: '00000000-0000-4000-8000-000000000001',
};

const key = (secret: string) => new TextEncoder().encode(secret);

describe('password', () => {
  test('hash bukan teks asli dan bisa diverifikasi', async () => {
    const hash = await hashPassword('Password123!');
    expect(hash).not.toContain('Password123!');
    expect(await verifyPassword('Password123!', hash)).toBe(true);
  });

  test('password salah ditolak', async () => {
    const hash = await hashPassword('Password123!');
    expect(await verifyPassword('password-lain', hash)).toBe(false);
  });

  test('hash dua kali berbeda (salt acak)', async () => {
    const a = await hashPassword('sama');
    const b = await hashPassword('sama');
    expect(a).not.toBe(b);
  });

  test('hash yang rusak menghasilkan false, bukan error', async () => {
    expect(await verifyPassword('apa-saja', 'bukan-hash')).toBe(false);
  });
});

describe('access token', () => {
  test('sign lalu verify mengembalikan data pengguna', async () => {
    const token = await signAccessToken(user);
    expect(await verifyAccessToken(token)).toEqual(user);
  });

  test('admin tanpa vendor: vendorId bernilai null', async () => {
    const token = await signAccessToken({ id: user.id, role: 'admin', vendorId: null });
    expect((await verifyAccessToken(token)).vendorId).toBeNull();
  });

  test('payload yang dimodifikasi (naik jadi admin) ditolak', async () => {
    const token = await signAccessToken(user);
    const [header, , signature] = token.split('.');
    const payload = Buffer.from(
      JSON.stringify({ sub: user.id, role: 'admin', vendor_id: null, iss: 'workticket-api', exp: 9999999999 }),
    ).toString('base64url');
    await expect(verifyAccessToken(`${header}.${payload}.${signature}`)).rejects.toThrow();
  });

  test('token kedaluwarsa ditolak', async () => {
    const expired = await new SignJWT({ role: 'admin', vendor_id: null })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(user.id)
      .setIssuer('workticket-api')
      .setIssuedAt()
      .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
      .sign(key(env.JWT_ACCESS_SECRET));
    await expect(verifyAccessToken(expired)).rejects.toThrow();
  });

  test('token yang ditandatangani secret refresh ditolak sebagai access token', async () => {
    const token = await new SignJWT({ role: 'admin', vendor_id: null })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(user.id)
      .setIssuer('workticket-api')
      .setIssuedAt()
      .setExpirationTime('15m')
      .sign(key(env.JWT_REFRESH_SECRET));
    await expect(verifyAccessToken(token)).rejects.toThrow();
  });
});

describe('refresh token', () => {
  test('sign lalu verify mengembalikan userId dan jti', async () => {
    const issued = await signRefreshToken(user.id);
    expect(await verifyRefreshToken(issued.token)).toEqual({ userId: user.id, jti: issued.jti });
    expect(issued.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  test('dua token untuk pengguna yang sama berbeda (jti unik)', async () => {
    const a = await signRefreshToken(user.id);
    const b = await signRefreshToken(user.id);
    expect(a.jti).not.toBe(b.jti);
    expect(a.token).not.toBe(b.token);
  });

  test('access token ditolak sebagai refresh token', async () => {
    const access = await signAccessToken(user);
    await expect(verifyRefreshToken(access)).rejects.toThrow();
  });

  test('hashRefreshToken menghasilkan SHA-256 heksadesimal 64 karakter yang stabil', async () => {
    const { token } = await signRefreshToken(user.id);
    expect(hashRefreshToken(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashRefreshToken(token)).toBe(hashRefreshToken(token));
  });
});