import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { prisma } from '../../src/config/prisma';
import {
  as,
  createTicket,
  createWorld,
  futureIso,
  resetDb,
  startServer,
  stopServer,
  tokensFor,
  type World,
} from '../helpers/testkit';

let W: World;

const clientOf = async (email: string) => as((await tokensFor(email)).access_token);
const fieldsOf = (res: { body: any }): string[] => res.body.error.details.map((d: { field: string }) => d.field);

beforeAll(() => startServer());
afterAll(() => stopServer());

beforeEach(async () => {
  await resetDb();
  W = await createWorld();
});

describe('POST /tickets', () => {
  test('admin membuat tiket: nomor otomatis, status open, riwayat pertama tercatat', async () => {
    const admin = await clientOf(W.admin.email);
    const res = await admin.post('/tickets', {
      title: 'AC ruang server rusak',
      description: 'Tidak dingin',
      priority: 'high',
      due_at: futureIso(3),
      vendor_id: W.vendorA.id,
    });
    expect(res.status).toBe(201);
    const t = res.body.data;
    expect(t.ticket_number).toMatch(/^WT-\d{4}-\d{6}$/);
    expect(t).toMatchObject({
      status: 'open',
      version: 1,
      priority: 'high',
      vendor_id: W.vendorA.id,
      created_by: W.admin.id,
      assigned_to: null,
      description: 'Tidak dingin',
    });
    expect(t.status_history).toHaveLength(1);
    expect(t.status_history[0]).toMatchObject({ from_status: null, to_status: 'open', changed_by: { id: W.admin.id } });
  });

  test('prioritas default medium dan nomor tiket bertambah berurutan', async () => {
    const admin = await clientOf(W.admin.email);
    const a = await admin.post('/tickets', { title: 'Tiket pertama', vendor_id: W.vendorA.id });
    const b = await admin.post('/tickets', { title: 'Tiket kedua', vendor_id: W.vendorA.id });
    expect(a.body.data.priority).toBe('medium');
    expect(b.body.data.ticket_number > a.body.data.ticket_number).toBe(true);
  });

  test('teknisi dan vendor tidak boleh membuat tiket: 403 (skenario 2)', async () => {
    const body = { title: 'Dilarang membuat', vendor_id: W.vendorA.id };
    expect((await (await clientOf(W.techA1.email)).post('/tickets', body)).status).toBe(403);
    expect((await (await clientOf(W.mgrA.email)).post('/tickets', body)).status).toBe(403);
  });

  test('body kosong: 400 dengan details untuk title dan vendor_id (skenario 9)', async () => {
    const res = await (await clientOf(W.admin.email)).post('/tickets', {});
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(fieldsOf(res)).toContain('title');
    expect(fieldsOf(res)).toContain('vendor_id');
  });

  test('tipe data salah: 400 (skenario 9)', async () => {
    const res = await (await clientOf(W.admin.email)).post('/tickets', {
      title: 123,
      priority: 'super',
      vendor_id: 'bukan-uuid',
    });
    expect(res.status).toBe(400);
    for (const field of ['title', 'priority', 'vendor_id']) expect(fieldsOf(res)).toContain(field);
  });

  test('due_at di masa lalu atau format salah: 400 pada field due_at', async () => {
    const admin = await clientOf(W.admin.email);
    for (const due_at of [futureIso(-1), '31-12-2026']) {
      const res = await admin.post('/tickets', { title: 'Batas waktu salah', vendor_id: W.vendorA.id, due_at });
      expect(res.status).toBe(400);
      expect(fieldsOf(res)).toContain('due_at');
    }
  });

  test('vendor tidak ada atau nonaktif: 422 VENDOR_NOT_FOUND', async () => {
    const admin = await clientOf(W.admin.email);
    const tidakAda = await admin.post('/tickets', { title: 'Vendor hantu', vendor_id: crypto.randomUUID() });
    expect(tidakAda.status).toBe(422);
    expect(tidakAda.body.error.code).toBe('VENDOR_NOT_FOUND');

    await prisma.vendor.update({ where: { id: W.vendorB.id }, data: { isActive: false } });
    const nonaktif = await admin.post('/tickets', { title: 'Vendor nonaktif', vendor_id: W.vendorB.id });
    expect(nonaktif.status).toBe(422);
  });
});

describe('GET /tickets: daftar, cakupan, filter', () => {
  let tOpenA: Awaited<ReturnType<typeof createTicket>>;
  let tAssignedA: Awaited<ReturnType<typeof createTicket>>;

  beforeEach(async () => {
    const base = { createdById: W.admin.id };
    tOpenA = await createTicket({ ...base, vendorId: W.vendorA.id, title: 'Genset mati', priority: 'urgent' });
    tAssignedA = await createTicket({
      ...base,
      vendorId: W.vendorA.id,
      title: 'Lampu lobi',
      status: 'assigned',
      assignedToId: W.techA1.id,
      version: 2,
    });
    await createTicket({
      ...base,
      vendorId: W.vendorA.id,
      title: 'Pompa air',
      status: 'in_progress',
      assignedToId: W.techA2.id,
      version: 3,
    });
    await createTicket({ ...base, vendorId: W.vendorB.id, title: 'Genset cadangan' });
  });

  const titles = (res: { body: any }): string[] => res.body.data.map((t: { title: string }) => t.title).sort();

  test('admin melihat semua; vendor hanya tiket vendornya; teknisi hanya yang ditugaskan', async () => {
    expect((await (await clientOf(W.admin.email)).get('/tickets')).body.meta.total).toBe(4);
    expect(titles(await (await clientOf(W.mgrA.email)).get('/tickets'))).toEqual(['Genset mati', 'Lampu lobi', 'Pompa air']);
    expect(titles(await (await clientOf(W.mgrB.email)).get('/tickets'))).toEqual(['Genset cadangan']);
    expect(titles(await (await clientOf(W.techA1.email)).get('/tickets'))).toEqual(['Lampu lobi']);
    expect((await (await clientOf(W.techB1.email)).get('/tickets')).body.meta.total).toBe(0);
  });

  test('filter status, priority, dan q (tidak peka huruf besar; nomor tiket juga bisa dicari)', async () => {
    const admin = await clientOf(W.admin.email);
    expect((await admin.get('/tickets?status=open')).body.meta.total).toBe(2);
    expect(titles(await admin.get('/tickets?priority=urgent'))).toEqual(['Genset mati']);
    expect(titles(await admin.get('/tickets?q=GENSET'))).toEqual(['Genset cadangan', 'Genset mati']);
    expect(titles(await admin.get(`/tickets?q=${tOpenA.ticketNumber}`))).toEqual(['Genset mati']);
  });

  test('filter dari klien tidak bisa melonggarkan cakupan vendor', async () => {
    const res = await (await clientOf(W.mgrA.email)).get('/tickets?q=Genset');
    expect(titles(res)).toEqual(['Genset mati']);
  });

  test('pagination dan meta', async () => {
    const res = await (await clientOf(W.admin.email)).get('/tickets?limit=2&page=2');
    expect(res.body.data).toHaveLength(2);
    expect(res.body.meta).toEqual({ page: 2, limit: 2, total: 4 });
  });

  test('daftar tidak memuat deskripsi, tetapi memuat vendor dan teknisi', async () => {
    const res = await (await clientOf(W.admin.email)).get('/tickets?q=Lampu');
    const item = res.body.data[0];
    expect(item).not.toHaveProperty('description');
    expect(item.vendor).toMatchObject({ id: W.vendorA.id, name: 'Vendor A' });
    expect(item.assignee).toMatchObject({ id: W.techA1.id });
    expect(item.id).toBe(tAssignedA.id);
  });

  test('tiket yang di-soft-delete tidak muncul', async () => {
    await prisma.ticket.update({ where: { id: tOpenA.id }, data: { deletedAt: new Date() } });
    expect((await (await clientOf(W.admin.email)).get('/tickets')).body.meta.total).toBe(3);
  });

  test('query tidak valid: 400', async () => {
    const admin = await clientOf(W.admin.email);
    expect((await admin.get('/tickets?limit=1000')).status).toBe(400);
    expect((await admin.get('/tickets?status=ngawur')).status).toBe(400);
  });
});

describe('GET /tickets/:id', () => {
  test('cakupan: milik sendiri 200; milik vendor lain, tidak ditugaskan, atau dihapus 404; bukan uuid 400', async () => {
    const base = { createdById: W.admin.id };
    const tA = await createTicket({ ...base, vendorId: W.vendorA.id, status: 'assigned', assignedToId: W.techA1.id, version: 2 });
    const tB = await createTicket({ ...base, vendorId: W.vendorB.id });
    const mgrA = await clientOf(W.mgrA.email);
    const techA1 = await clientOf(W.techA1.email);
    const techA2 = await clientOf(W.techA2.email);

    expect((await mgrA.get(`/tickets/${tA.id}`)).status).toBe(200);
    expect((await mgrA.get(`/tickets/${tB.id}`)).status).toBe(404);
    expect((await techA1.get(`/tickets/${tA.id}`)).status).toBe(200);
    expect((await techA2.get(`/tickets/${tA.id}`)).status).toBe(404);
    expect((await (await clientOf(W.admin.email)).get(`/tickets/${tB.id}`)).status).toBe(200);
    expect((await mgrA.get('/tickets/bukan-uuid')).status).toBe(400);

    await prisma.ticket.update({ where: { id: tA.id }, data: { deletedAt: new Date() } });
    expect((await mgrA.get(`/tickets/${tA.id}`)).status).toBe(404);
  });

  test('detail memuat deskripsi, riwayat, allowed_transitions, dan can_assign sesuai peran', async () => {
    const admin = await clientOf(W.admin.email);
    const created = await admin.post('/tickets', { title: 'Detail uji', description: 'Isi deskripsi', vendor_id: W.vendorA.id });
    const id = created.body.data.id;

    const asAdmin = (await admin.get(`/tickets/${id}`)).body.data;
    expect(asAdmin.description).toBe('Isi deskripsi');
    expect(asAdmin.allowed_transitions).toEqual(['cancelled']);
    expect(asAdmin.can_assign).toBe(false);

    const asVendor = (await (await clientOf(W.mgrA.email)).get(`/tickets/${id}`)).body.data;
    expect(asVendor.allowed_transitions).toEqual([]);
    expect(asVendor.can_assign).toBe(true);

    const assigned = await createTicket({
      createdById: W.admin.id,
      vendorId: W.vendorA.id,
      status: 'assigned',
      assignedToId: W.techA1.id,
      version: 2,
    });
    const asTech = (await (await clientOf(W.techA1.email)).get(`/tickets/${assigned.id}`)).body.data;
    expect(asTech.allowed_transitions).toEqual(['in_progress']);
    expect(asTech.can_assign).toBe(false);
  });
});

describe('PATCH /tickets/:id', () => {
  const newTicket = (status: 'open' | 'assigned' | 'completed' = 'open') =>
    createTicket({
      createdById: W.admin.id,
      vendorId: W.vendorA.id,
      status,
      assignedToId: status === 'open' ? null : W.techA1.id,
      version: status === 'open' ? 1 : status === 'assigned' ? 2 : 5,
    });

  test('admin mengubah data: 200, version naik satu, perubahan tersimpan', async () => {
    const t = await newTicket();
    const admin = await clientOf(W.admin.email);
    const res = await admin.patch(`/tickets/${t.id}`, { version: 1, title: 'Judul baru', priority: 'urgent', due_at: futureIso(5) });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ title: 'Judul baru', priority: 'urgent', version: 2 });
    expect((await admin.get(`/tickets/${t.id}`)).body.data.title).toBe('Judul baru');
  });

  test('null menghapus deskripsi dan batas waktu', async () => {
    const t = await newTicket();
    const admin = await clientOf(W.admin.email);
    await admin.patch(`/tickets/${t.id}`, { version: 1, description: 'Isi', due_at: futureIso(5) });
    const res = await admin.patch(`/tickets/${t.id}`, { version: 2, description: null, due_at: null });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ description: null, due_at: null });
  });

  test('tanpa version atau hanya version: 400', async () => {
    const t = await newTicket();
    const admin = await clientOf(W.admin.email);
    expect((await admin.patch(`/tickets/${t.id}`, { title: 'Tanpa version' })).status).toBe(400);
    expect((await admin.patch(`/tickets/${t.id}`, { version: 1 })).status).toBe(400);
  });

  test('version usang: 409 VERSION_CONFLICT dengan current_version', async () => {
    const t = await newTicket();
    const admin = await clientOf(W.admin.email);
    await admin.patch(`/tickets/${t.id}`, { version: 1, title: 'Perubahan pertama' });
    const res = await admin.patch(`/tickets/${t.id}`, { version: 1, title: 'Memakai versi lama' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('VERSION_CONFLICT');
    expect(res.body.error.details[0].current_version).toBe(2);
  });

  test('dua perubahan bersamaan dengan version sama: satu berhasil, satu 409 (skenario 5)', async () => {
    const t = await newTicket();
    const admin = await clientOf(W.admin.email);
    const [a, b] = await Promise.all([
      admin.patch(`/tickets/${t.id}`, { version: 1, title: 'Admin A' }),
      admin.patch(`/tickets/${t.id}`, { version: 1, title: 'Admin B' }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect((await prisma.ticket.findUnique({ where: { id: t.id } }))!.version).toBe(2);
  });

  test('tiket completed bersifat baca-saja: 422 TICKET_READ_ONLY', async () => {
    const t = await newTicket('completed');
    const res = await (await clientOf(W.admin.email)).patch(`/tickets/${t.id}`, { version: 5, title: 'Ubah' });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('TICKET_READ_ONLY');
  });

  test('vendor hanya bisa diganti saat open; vendor tujuan harus ada', async () => {
    const admin = await clientOf(W.admin.email);
    const open = await newTicket('open');
    const ganti = await admin.patch(`/tickets/${open.id}`, { version: 1, vendor_id: W.vendorB.id });
    expect(ganti.status).toBe(200);
    expect(ganti.body.data.vendor_id).toBe(W.vendorB.id);

    const tidakAda = await admin.patch(`/tickets/${open.id}`, { version: 2, vendor_id: crypto.randomUUID() });
    expect(tidakAda.status).toBe(422);
    expect(tidakAda.body.error.code).toBe('VENDOR_NOT_FOUND');

    const assigned = await newTicket('assigned');
    const ditolak = await admin.patch(`/tickets/${assigned.id}`, { version: 2, vendor_id: W.vendorB.id });
    expect(ditolak.status).toBe(422);
    expect(ditolak.body.error.code).toBe('VENDOR_CHANGE_NOT_ALLOWED');
  });

  test('vendor dan teknisi tidak boleh mengubah data tiket: 403', async () => {
    const t = await newTicket('assigned');
    expect((await (await clientOf(W.mgrA.email)).patch(`/tickets/${t.id}`, { version: 2, title: 'X' })).status).toBe(403);
    expect((await (await clientOf(W.techA1.email)).patch(`/tickets/${t.id}`, { version: 2, title: 'X' })).status).toBe(403);
  });
});