// Scenario 2 (Guide Part 10): RBAC and data scope for /users.
// The ticketing component (technicians are not permitted to create tickets; Vendor A
// cannot access Vendor B’s tickets) is added in Phase 3, once the ticketing module is in place.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { prisma } from '../../src/config/prisma';
import {
  PASSWORD,
  api,
  createUser,
  createVendor,
  resetDb,
  startServer,
  stopServer,
  tokensFor,
} from '../helpers/testkit';

async function fixtures() {
  const vendorA = await createVendor('Vendor A');
  const vendorB = await createVendor('Vendor B');
  return {
    vendorA,
    vendorB,
    admin: await createUser({ role: 'admin', email: 'admin@test.local' }),
    mgrA: await createUser({ role: 'vendor', vendorId: vendorA.id, email: 'vendor-a@test.local' }),
    mgrB: await createUser({ role: 'vendor', vendorId: vendorB.id, email: 'vendor-b@test.local' }),
    techA1: await createUser({ role: 'technician', vendorId: vendorA.id, email: 'teknisi-a1@test.local' }),
    techA2: await createUser({ role: 'technician', vendorId: vendorA.id, email: 'teknisi-a2@test.local' }),
    techB1: await createUser({ role: 'technician', vendorId: vendorB.id, email: 'teknisi-b1@test.local' }),
  };
}

let F: Awaited<ReturnType<typeof fixtures>>;

beforeAll(() => startServer());
afterAll(() => stopServer());

beforeEach(async () => {
  await resetDb();
  F = await fixtures();
});

const tokenOf = async (email: string) => (await tokensFor(email)).access_token;
const emailsOf = (body: { data: { email: string }[] }) => body.data.map((u) => u.email).sort();

describe('akses dasar', () => {
  test('tanpa token: 401', async () => {
    expect((await api('GET', '/users')).status).toBe(401);
  });

  test('teknisi: 403 pada semua route /users', async () => {
    const token = await tokenOf(F.techA1.email);
    expect((await api('GET', '/users', { token })).status).toBe(403);
    expect((await api('POST', '/users', { token, body: {} })).status).toBe(403);
    expect((await api('GET', `/users/${F.techA2.id}`, { token })).status).toBe(403);
    expect((await api('PATCH', `/users/${F.techA2.id}`, { token, body: { full_name: 'X' } })).status).toBe(403);
  });
});

describe('GET /users dan /users/:id: cakupan data', () => {
  test('vendor A hanya melihat teknisi vendornya sendiri', async () => {
    const res = await api('GET', '/users', { token: await tokenOf(F.mgrA.email) });
    expect(res.status).toBe(200);
    expect(emailsOf(res.body)).toEqual(['teknisi-a1@test.local', 'teknisi-a2@test.local']);
    expect(res.body.meta).toMatchObject({ page: 1, limit: 20, total: 2 });
  });

  test('filter vendor_id vendor lain tidak melonggarkan cakupan', async () => {
    const token = await tokenOf(F.mgrA.email);
    const res = await api('GET', `/users?vendor_id=${F.vendorB.id}`, { token });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
    expect(res.body.meta.total).toBe(0);
  });

  test('vendor tidak bisa melihat akun role vendor atau admin lewat filter', async () => {
    const token = await tokenOf(F.mgrA.email);
    expect((await api('GET', '/users?role=vendor', { token })).body.meta.total).toBe(0);
    expect((await api('GET', '/users?role=admin', { token })).body.meta.total).toBe(0);
  });

  test('vendor A membuka teknisi sendiri: 200; teknisi vendor B dan admin: 404', async () => {
    const token = await tokenOf(F.mgrA.email);
    expect((await api('GET', `/users/${F.techA1.id}`, { token })).status).toBe(200);
    expect((await api('GET', `/users/${F.techB1.id}`, { token })).status).toBe(404);
    expect((await api('GET', `/users/${F.admin.id}`, { token })).status).toBe(404);
  });

  test('ID bukan UUID: 400 VALIDATION_ERROR', async () => {
    const res = await api('GET', '/users/bukan-uuid', { token: await tokenOf(F.admin.email) });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('admin melihat semua, bisa memfilter, mencari, dan memakai pagination', async () => {
    const token = await tokenOf(F.admin.email);
    expect((await api('GET', '/users', { token })).body.meta.total).toBe(6);
    expect((await api('GET', '/users?role=technician', { token })).body.meta.total).toBe(3);

    const cari = await api('GET', '/users?q=TEKNISI-B', { token });
    expect(emailsOf(cari.body)).toEqual(['teknisi-b1@test.local']);

    const halaman2 = await api('GET', '/users?limit=2&page=2', { token });
    expect(halaman2.body.data).toHaveLength(2);
    expect(halaman2.body.meta).toMatchObject({ page: 2, limit: 2, total: 6 });
  });
});

describe('POST /users', () => {
  const baru = { email: 'Baru@Test.Local', password: 'PasswordBaru1', full_name: 'Teknisi Baru' };

  test('vendor A membuat teknisi: vendor_id otomatis vendor A, email dinormalisasi, bisa login', async () => {
    const res = await api('POST', '/users', { token: await tokenOf(F.mgrA.email), body: baru });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      email: 'baru@test.local',
      role: 'technician',
      vendor_id: F.vendorA.id,
      is_active: true,
    });
    expect(JSON.stringify(res.body)).not.toMatch(/password/i);

    const login = await api('POST', '/auth/login', {
      body: { email: 'baru@test.local', password: 'PasswordBaru1' },
    });
    expect(login.status).toBe(200);
  });

  test('vendor tidak boleh membuat role vendor atau admin: 403', async () => {
    const token = await tokenOf(F.mgrA.email);
    for (const role of ['vendor', 'admin']) {
      const res = await api('POST', '/users', { token, body: { ...baru, role } });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }
  });

  test('vendor A tidak boleh membuat akun di vendor B: 403', async () => {
    const res = await api('POST', '/users', {
      token: await tokenOf(F.mgrA.email),
      body: { ...baru, vendor_id: F.vendorB.id },
    });
    expect(res.status).toBe(403);
  });

  test('admin membuat akun vendor untuk vendor B: 201', async () => {
    const res = await api('POST', '/users', {
      token: await tokenOf(F.admin.email),
      body: { ...baru, role: 'vendor', vendor_id: F.vendorB.id },
    });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ role: 'vendor', vendor_id: F.vendorB.id });
  });

  test('admin: teknisi tanpa vendor_id, atau admin dengan vendor_id: 400', async () => {
    const token = await tokenOf(F.admin.email);
    const tanpaVendor = await api('POST', '/users', { token, body: baru });
    expect(tanpaVendor.status).toBe(400);
    expect(tanpaVendor.body.error.details[0].field).toBe('vendor_id');

    const adminDenganVendor = await api('POST', '/users', {
      token,
      body: { ...baru, role: 'admin', vendor_id: F.vendorA.id },
    });
    expect(adminDenganVendor.status).toBe(400);
  });

  test('vendor tidak ada atau nonaktif: 422 VENDOR_NOT_FOUND', async () => {
    const token = await tokenOf(F.admin.email);
    const tidakAda = await api('POST', '/users', { token, body: { ...baru, vendor_id: crypto.randomUUID() } });
    expect(tidakAda.status).toBe(422);
    expect(tidakAda.body.error.code).toBe('VENDOR_NOT_FOUND');

    await prisma.vendor.update({ where: { id: F.vendorB.id }, data: { isActive: false } });
    const nonaktif = await api('POST', '/users', { token, body: { ...baru, vendor_id: F.vendorB.id } });
    expect(nonaktif.status).toBe(422);
  });

  test('email ganda (tidak peka huruf besar): 409 EMAIL_ALREADY_USED', async () => {
    const res = await api('POST', '/users', {
      token: await tokenOf(F.mgrA.email),
      body: { ...baru, email: 'TEKNISI-A1@test.local' },
    });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('EMAIL_ALREADY_USED');
  });

  test('password kurang dari 8 karakter: 400', async () => {
    const res = await api('POST', '/users', {
      token: await tokenOf(F.mgrA.email),
      body: { ...baru, password: 'pendek' },
    });
    expect(res.status).toBe(400);
  });
});

describe('PATCH /users/:id', () => {
  test('vendor A mengubah nama dan telepon teknisinya; null menghapus telepon', async () => {
    const token = await tokenOf(F.mgrA.email);
    const a = await api('PATCH', `/users/${F.techA1.id}`, {
      token,
      body: { full_name: 'Nama Baru', phone: '0812345' },
    });
    expect(a.status).toBe(200);
    expect(a.body.data).toMatchObject({ full_name: 'Nama Baru', phone: '0812345' });

    const b = await api('PATCH', `/users/${F.techA1.id}`, { token, body: { phone: null } });
    expect(b.body.data.phone).toBeNull();
  });

  test('vendor A mengubah teknisi vendor B: 404 dan data tidak berubah', async () => {
    const res = await api('PATCH', `/users/${F.techB1.id}`, {
      token: await tokenOf(F.mgrA.email),
      body: { full_name: 'Diretas' },
    });
    expect(res.status).toBe(404);
    const user = await prisma.user.findUnique({ where: { id: F.techB1.id } });
    expect(user!.fullName).toBe(F.techB1.fullName);
  });

  test('menonaktifkan akun: tidak bisa login lagi dan refresh token lama dicabut', async () => {
    const sesi = await tokensFor(F.techA1.email);
    const res = await api('PATCH', `/users/${F.techA1.id}`, {
      token: await tokenOf(F.mgrA.email),
      body: { is_active: false },
    });
    expect(res.status).toBe(200);
    expect(res.body.data.is_active).toBe(false);

    const login = await api('POST', '/auth/login', { body: { email: F.techA1.email, password: PASSWORD } });
    expect(login.status).toBe(401);
    const refresh = await api('POST', '/auth/refresh', { body: { refresh_token: sesi.refresh_token } });
    expect(refresh.status).toBe(401);
  });

  test('reset password: sesi lama dicabut, password lama gagal, password baru berhasil', async () => {
    const sesi = await tokensFor(F.techA1.email);
    const res = await api('PATCH', `/users/${F.techA1.id}`, {
      token: await tokenOf(F.mgrA.email),
      body: { password: 'PasswordBaru456' },
    });
    expect(res.status).toBe(200);

    const refresh = await api('POST', '/auth/refresh', { body: { refresh_token: sesi.refresh_token } });
    expect(refresh.status).toBe(401);
    const lama = await api('POST', '/auth/login', { body: { email: F.techA1.email, password: PASSWORD } });
    expect(lama.status).toBe(401);
    const baru = await api('POST', '/auth/login', {
      body: { email: F.techA1.email, password: 'PasswordBaru456' },
    });
    expect(baru.status).toBe(200);
  });

  test('admin tidak bisa menonaktifkan akunnya sendiri: 422', async () => {
    const res = await api('PATCH', `/users/${F.admin.id}`, {
      token: await tokenOf(F.admin.email),
      body: { is_active: false },
    });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('CANNOT_DEACTIVATE_SELF');
  });

  test('body kosong: 400', async () => {
    const res = await api('PATCH', `/users/${F.techA1.id}`, {
      token: await tokenOf(F.mgrA.email),
      body: {},
    });
    expect(res.status).toBe(400);
  });
});