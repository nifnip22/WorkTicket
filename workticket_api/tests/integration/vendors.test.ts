import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { api, as, createWorld, resetDb, startServer, stopServer, tokensFor, type World } from '../helpers/testkit';

let W: World;
const clientOf = async (email: string) => as((await tokensFor(email)).access_token);

beforeAll(() => startServer());
afterAll(() => stopServer());

beforeEach(async () => {
  await resetDb();
  W = await createWorld();
});

describe('hak akses', () => {
  test('tanpa token 401; vendor dan teknisi 403 pada semua route /vendors', async () => {
    expect((await api('GET', '/vendors')).status).toBe(401);
    for (const email of [W.mgrA.email, W.techA1.email]) {
      const c = await clientOf(email);
      expect((await c.get('/vendors')).status).toBe(403);
      expect((await c.get(`/vendors/${W.vendorA.id}`)).status).toBe(403);
      expect((await c.post('/vendors', { name: 'Vendor Baru' })).status).toBe(403);
      expect((await c.patch(`/vendors/${W.vendorA.id}`, { name: 'Diubah' })).status).toBe(403);
    }
  });
});

describe('CRUD oleh admin', () => {
  test('buat, baca, ubah, dan nonaktifkan vendor', async () => {
    const admin = await clientOf(W.admin.email);
    const created = await admin.post('/vendors', { name: 'PT Uji Coba', contact_email: 'Uji@Contoh.Test', contact_phone: '0812' });
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({ name: 'PT Uji Coba', contact_email: 'uji@contoh.test', is_active: true });
    const id = created.body.data.id;

    expect((await admin.get(`/vendors/${id}`)).body.data.name).toBe('PT Uji Coba');

    const updated = await admin.patch(`/vendors/${id}`, { name: 'PT Uji Coba Baru', contact_phone: null, is_active: false });
    expect(updated.status).toBe(200);
    expect(updated.body.data).toMatchObject({ name: 'PT Uji Coba Baru', contact_phone: null, is_active: false });
  });

  test('daftar: filter is_active, pencarian q, dan pagination', async () => {
    const admin = await clientOf(W.admin.email);
    const baru = await admin.post('/vendors', { name: 'Zeta Teknik' });
    await admin.patch(`/vendors/${baru.body.data.id}`, { is_active: false });

    expect((await admin.get('/vendors')).body.meta.total).toBe(3);
    expect((await admin.get('/vendors?is_active=false')).body.data.map((v: any) => v.name)).toEqual(['Zeta Teknik']);
    expect((await admin.get('/vendors?q=vendor')).body.meta.total).toBe(2);

    const page = await admin.get('/vendors?limit=2&page=2');
    expect(page.body.data).toHaveLength(1);
    expect(page.body.meta).toEqual({ page: 2, limit: 2, total: 3 });
  });

  test('ID tidak dikenal 404; bukan uuid 400', async () => {
    const admin = await clientOf(W.admin.email);
    expect((await admin.get(`/vendors/${crypto.randomUUID()}`)).status).toBe(404);
    expect((await admin.patch(`/vendors/${crypto.randomUUID()}`, { name: 'X' })).status).toBe(404);
    expect((await admin.get('/vendors/bukan-uuid')).status).toBe(400);
  });
});

describe('validasi input (skenario 9)', () => {
  test('nama kosong, email tidak valid, atau tipe salah: 400 dengan details', async () => {
    const admin = await clientOf(W.admin.email);
    for (const body of [{}, { name: '' }, { name: 'PT X', contact_email: 'bukan-email' }, { name: 123 }]) {
      const res = await admin.post('/vendors', body);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(res.body.error.details.length).toBeGreaterThan(0);
    }
  });

  test('PATCH dengan body kosong atau is_active bukan boolean: 400', async () => {
    const admin = await clientOf(W.admin.email);
    expect((await admin.patch(`/vendors/${W.vendorA.id}`, {})).status).toBe(400);
    expect((await admin.patch(`/vendors/${W.vendorA.id}`, { is_active: 'ya' })).status).toBe(400);
  });
});