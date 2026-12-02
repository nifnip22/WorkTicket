// Scenario 1 (Guide Part 10): login, token expiration, refresh with rotation,
// refresh token reuse, logout. Run: bun test tests/integration
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { prisma } from '../../src/config/prisma';
import {
  PASSWORD,
  api,
  createUser,
  createVendor,
  expiredAccessToken,
  resetDb,
  startServer,
  stopServer,
  tokensFor,
} from '../helpers/testkit';

const EMAIL = 'teknisi@test.local';
let vendorId: string;
let tech: Awaited<ReturnType<typeof createUser>>;

beforeAll(() => startServer());
afterAll(() => stopServer());

beforeEach(async () => {
  await resetDb();
  vendorId = (await createVendor()).id;
  tech = await createUser({ role: 'technician', vendorId, email: EMAIL });
});

describe('POST /auth/login', () => {
  test('kredensial benar: 200, token, dan data pengguna tanpa password_hash', async () => {
    const res = await api('POST', '/auth/login', { body: { email: EMAIL, password: PASSWORD } });
    expect(res.status).toBe(200);
    expect(typeof res.body.data.access_token).toBe('string');
    expect(typeof res.body.data.refresh_token).toBe('string');
    expect(res.body.data.user).toMatchObject({
      id: tech.id,
      email: EMAIL,
      role: 'technician',
      vendor_id: vendorId,
    });
    expect(JSON.stringify(res.body)).not.toMatch(/password/i);
  });

  test('email dinormalisasi: huruf besar dan spasi tetap bisa login', async () => {
    const res = await api('POST', '/auth/login', {
      body: { email: '  Teknisi@Test.Local ', password: PASSWORD },
    });
    expect(res.status).toBe(200);
  });

  test('password salah dan email tidak terdaftar: 401 dengan pesan yang sama', async () => {
    const salah = await api('POST', '/auth/login', { body: { email: EMAIL, password: 'salah-sekali' } });
    const tidakAda = await api('POST', '/auth/login', {
      body: { email: 'tidak-ada@test.local', password: PASSWORD },
    });
    expect(salah.status).toBe(401);
    expect(tidakAda.status).toBe(401);
    expect(salah.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(salah.body.error).toEqual(tidakAda.body.error);
  });

  test('akun nonaktif: 401 INVALID_CREDENTIALS', async () => {
    await createUser({ role: 'technician', vendorId, email: 'nonaktif@test.local', isActive: false });
    const res = await api('POST', '/auth/login', {
      body: { email: 'nonaktif@test.local', password: PASSWORD },
    });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  test('body tidak valid: 400 VALIDATION_ERROR dengan details per field', async () => {
    const res = await api('POST', '/auth/login', { body: { email: 'bukan-email' } });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    const fields = (res.body.error.details as { field: string }[]).map((d) => d.field);
    expect(fields).toContain('email');
    expect(fields).toContain('password');
  });

  test('refresh token disimpan sebagai hash SHA-256 dan last_login_at terisi', async () => {
    const { refresh_token } = await tokensFor(EMAIL);
    const rows = await prisma.refreshToken.findMany({ where: { userId: tech.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(rows[0]!.tokenHash).not.toBe(refresh_token);
    const user = await prisma.user.findUnique({ where: { id: tech.id } });
    expect(user!.lastLoginAt).not.toBeNull();
  });
});

describe('GET /auth/me', () => {
  test('tanpa token: 401 UNAUTHORIZED', async () => {
    const res = await api('GET', '/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  test('token palsu: 401', async () => {
    const res = await api('GET', '/auth/me', { token: 'abc.def.ghi' });
    expect(res.status).toBe(401);
  });

  test('token kedaluwarsa: 401 TOKEN_EXPIRED', async () => {
    const res = await api('GET', '/auth/me', { token: await expiredAccessToken(tech.id) });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('TOKEN_EXPIRED');
  });

  test('token valid: 200 dengan profil dan vendor', async () => {
    const { access_token } = await tokensFor(EMAIL);
    const res = await api('GET', '/auth/me', { token: access_token });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ email: EMAIL, role: 'technician', vendor: { id: vendorId } });
  });

  test('akun dinonaktifkan setelah login: /me ditolak 401', async () => {
    const { access_token } = await tokensFor(EMAIL);
    await prisma.user.update({ where: { id: tech.id }, data: { isActive: false } });
    const res = await api('GET', '/auth/me', { token: access_token });
    expect(res.status).toBe(401);
  });
});

describe('POST /auth/refresh', () => {
  test('rotasi: token baru berbeda, bisa dipakai, token lama tercatat dicabut', async () => {
    const first = await tokensFor(EMAIL);
    const res = await api('POST', '/auth/refresh', { body: { refresh_token: first.refresh_token } });
    expect(res.status).toBe(200);
    expect(res.body.data.refresh_token).not.toBe(first.refresh_token);

    const me = await api('GET', '/auth/me', { token: res.body.data.access_token });
    expect(me.status).toBe(200);

    const rows = await prisma.refreshToken.findMany({ where: { userId: tech.id } });
    expect(rows).toHaveLength(2);
    expect(rows.filter((r) => r.revokedAt !== null)).toHaveLength(1);
  });

  test('token lama dipakai ulang: 401, dan token baru hasil rotasi ikut dicabut', async () => {
    const first = await tokensFor(EMAIL);
    const second = await api('POST', '/auth/refresh', { body: { refresh_token: first.refresh_token } });
    expect(second.status).toBe(200);

    const reuse = await api('POST', '/auth/refresh', { body: { refresh_token: first.refresh_token } });
    expect(reuse.status).toBe(401);
    expect(reuse.body.error.code).toBe('INVALID_REFRESH_TOKEN');

    const afterReuse = await api('POST', '/auth/refresh', {
      body: { refresh_token: second.body.data.refresh_token },
    });
    expect(afterReuse.status).toBe(401);
  });

  test('access token tidak bisa dipakai sebagai refresh token: 401', async () => {
    const { access_token } = await tokensFor(EMAIL);
    const res = await api('POST', '/auth/refresh', { body: { refresh_token: access_token } });
    expect(res.status).toBe(401);
  });

  test('refresh token yang sudah kedaluwarsa di database: 401', async () => {
    const { refresh_token } = await tokensFor(EMAIL);
    await prisma.refreshToken.updateMany({
      where: { userId: tech.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const res = await api('POST', '/auth/refresh', { body: { refresh_token } });
    expect(res.status).toBe(401);
  });

  test('akun dinonaktifkan: refresh ditolak 401 dan semua sesi dicabut', async () => {
    const { refresh_token } = await tokensFor(EMAIL);
    await prisma.user.update({ where: { id: tech.id }, data: { isActive: false } });
    const res = await api('POST', '/auth/refresh', { body: { refresh_token } });
    expect(res.status).toBe(401);
    const aktif = await prisma.refreshToken.count({ where: { userId: tech.id, revokedAt: null } });
    expect(aktif).toBe(0);
  });

  test('body kosong: 400 VALIDATION_ERROR', async () => {
    const res = await api('POST', '/auth/refresh', { body: {} });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('POST /auth/logout', () => {
  test('mencabut refresh token: 204, lalu refresh dengan token itu ditolak', async () => {
    const { access_token, refresh_token } = await tokensFor(EMAIL);
    const out = await api('POST', '/auth/logout', { token: access_token, body: { refresh_token } });
    expect(out.status).toBe(204);

    const res = await api('POST', '/auth/refresh', { body: { refresh_token } });
    expect(res.status).toBe(401);
  });

  test('tanpa access token: 401', async () => {
    const { refresh_token } = await tokensFor(EMAIL);
    const res = await api('POST', '/auth/logout', { body: { refresh_token } });
    expect(res.status).toBe(401);
  });

  test('idempoten: logout dua kali tetap 204', async () => {
    const { access_token, refresh_token } = await tokensFor(EMAIL);
    const a = await api('POST', '/auth/logout', { token: access_token, body: { refresh_token } });
    const b = await api('POST', '/auth/logout', { token: access_token, body: { refresh_token } });
    expect(a.status).toBe(204);
    expect(b.status).toBe(204);
  });

  test('tidak bisa mencabut refresh token milik pengguna lain', async () => {
    await createUser({ role: 'technician', vendorId, email: 'lain@test.local' });
    const korban = await tokensFor(EMAIL);
    const penyerang = await tokensFor('lain@test.local');

    const out = await api('POST', '/auth/logout', {
      token: penyerang.access_token,
      body: { refresh_token: korban.refresh_token },
    });
    expect(out.status).toBe(204);

    const res = await api('POST', '/auth/refresh', { body: { refresh_token: korban.refresh_token } });
    expect(res.status).toBe(200);
  });
});