import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { prisma } from '../../src/config/prisma';
import type { TicketStatus } from '../../src/modules/tickets/state-machine';
import { as, createTicket, createWorld, resetDb, startServer, stopServer, tokensFor, type World } from '../helpers/testkit';

type Client = ReturnType<typeof as>;

let W: World;
let S: { admin: Client; mgrA: Client; mgrB: Client; techA1: Client; techA2: Client; techB1: Client };

const clientOf = async (email: string) => as((await tokensFor(email)).access_token);

beforeAll(() => startServer());
afterAll(() => stopServer());

beforeEach(async () => {
  await resetDb();
  W = await createWorld();
  S = {
    admin: await clientOf(W.admin.email),
    mgrA: await clientOf(W.mgrA.email),
    mgrB: await clientOf(W.mgrB.email),
    techA1: await clientOf(W.techA1.email),
    techA2: await clientOf(W.techA2.email),
    techB1: await clientOf(W.techB1.email),
  };
});

async function addAfterAttachment(ticketId: string, uploadedById: string) {
  await prisma.attachment.create({
    data: {
      ticketId,
      uploadedById,
      fileKey: `tickets/${ticketId}/${randomUUID()}.png`,
      fileName: 'bukti-selesai.png',
      mimeType: 'image/png',
      sizeBytes: 128,
      kind: 'after',
    },
  });
}

// version = the number of states that have been passed through (same as the seed data).
const VERSION: Record<TicketStatus, number> = {
  open: 1,
  assigned: 2,
  in_progress: 3,
  waiting_review: 4,
  completed: 5,
  rejected: 5,
  cancelled: 2,
};

/** Vendor A tickets in a specific status are assigned to technician A1 (excluding 'open' and 'cancelled'). */
const mk = (status: TicketStatus) =>
  createTicket({
    createdById: W.admin.id,
    vendorId: W.vendorA.id,
    status,
    assignedToId: status === 'open' || status === 'cancelled' ? null : W.techA1.id,
    version: VERSION[status],
  });

const historyCount = (ticketId: string) => prisma.ticketStatusHistory.count({ where: { ticketId } });

describe('alur lengkap (skenario 3)', () => {
  test('open > assigned > in_progress > waiting_review > completed, dengan riwayat dan versi benar', async () => {
    const created = await S.admin.post('/tickets', { title: 'Perbaikan AC', vendor_id: W.vendorA.id });
    const id = created.body.data.id;

    let res = await S.mgrA.post(`/tickets/${id}/assign`, { technician_id: W.techA1.id, version: 1 });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'assigned', version: 2, assigned_to: W.techA1.id });

    res = await S.techA1.post(`/tickets/${id}/transition`, { to: 'in_progress', version: 2 });
    expect(res.body.data).toMatchObject({ status: 'in_progress', version: 3 });

    await addAfterAttachment(id, W.techA1.id);
    res = await S.techA1.post(`/tickets/${id}/transition`, { to: 'waiting_review', version: 3 });
    expect(res.body.data).toMatchObject({ status: 'waiting_review', version: 4 });

    res = await S.admin.post(`/tickets/${id}/transition`, { to: 'completed', version: 4 });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'completed', version: 5, allowed_transitions: [] });

    const history = res.body.data.status_history;
    expect(history.map((h: any) => [h.from_status, h.to_status])).toEqual([
      [null, 'open'],
      ['open', 'assigned'],
      ['assigned', 'in_progress'],
      ['in_progress', 'waiting_review'],
      ['waiting_review', 'completed'],
    ]);
    expect(history.map((h: any) => h.changed_by.id)).toEqual([W.admin.id, W.mgrA.id, W.techA1.id, W.techA1.id, W.admin.id]);
  });

  test('jalur penolakan: rejected (dengan catatan), diperbaiki, lalu selesai', async () => {
    const id = (await S.admin.post('/tickets', { title: 'Perbaikan pintu', vendor_id: W.vendorA.id })).body.data.id;
    await S.mgrA.post(`/tickets/${id}/assign`, { technician_id: W.techA1.id, version: 1 });
    await S.techA1.post(`/tickets/${id}/transition`, { to: 'in_progress', version: 2 });
    await addAfterAttachment(id, W.techA1.id);
    await S.techA1.post(`/tickets/${id}/transition`, { to: 'waiting_review', version: 3 });

    const rejected = await S.admin.post(`/tickets/${id}/transition`, { to: 'rejected', note: 'Foto kurang jelas', version: 4 });
    expect(rejected.body.data.status).toBe('rejected');
    expect(rejected.body.data.status_history.at(-1).note).toBe('Foto kurang jelas');

    expect((await S.techA1.post(`/tickets/${id}/transition`, { to: 'in_progress', version: 5 })).body.data.version).toBe(6);
    expect((await S.techA1.post(`/tickets/${id}/transition`, { to: 'waiting_review', version: 6 })).body.data.version).toBe(7);
    const done = await S.admin.post(`/tickets/${id}/transition`, { to: 'completed', version: 7 });
    expect(done.body.data).toMatchObject({ status: 'completed', version: 8 });
  });

  test('pembatalan oleh admin dari open dan dari assigned (catatan wajib)', async () => {
    const open = await mk('open');
    const a = await S.admin.post(`/tickets/${open.id}/transition`, { to: 'cancelled', note: 'Tidak jadi', version: 1 });
    expect(a.body.data).toMatchObject({ status: 'cancelled', allowed_transitions: [] });

    const assigned = await mk('assigned');
    const b = await S.admin.post(`/tickets/${assigned.id}/transition`, { to: 'cancelled', note: 'Dibatalkan', version: 2 });
    expect(b.body.data.status).toBe('cancelled');
  });

  test('vendor juga boleh mengajukan review', async () => {
    const t = await mk('in_progress');
    await addAfterAttachment(t.id, W.techA1.id);
    const res = await S.mgrA.post(`/tickets/${t.id}/transition`, { to: 'waiting_review', version: 3 });
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('waiting_review');
  });

  test('mengganti teknisi saat assigned: riwayat mencatat "Teknisi diganti", akses pindah ke teknisi baru', async () => {
    const id = (await S.admin.post('/tickets', { title: 'Ganti teknisi', vendor_id: W.vendorA.id })).body.data.id;
    await S.mgrA.post(`/tickets/${id}/assign`, { technician_id: W.techA1.id, version: 1 });
    const res = await S.mgrA.post(`/tickets/${id}/assign`, { technician_id: W.techA2.id, version: 2 });

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'assigned', version: 3, assigned_to: W.techA2.id });
    expect(res.body.data.status_history.at(-1).note).toBe('Teknisi diganti');
    expect((await S.techA1.get(`/tickets/${id}`)).status).toBe(404);
    expect((await S.techA2.get(`/tickets/${id}`)).status).toBe(200);
  });
});

describe('penugasan: aturan dan hak akses', () => {
  test('hanya vendor pemilik tiket: admin dan teknisi 403, vendor lain 404', async () => {
    const t = await mk('open');
    const body = { technician_id: W.techA1.id, version: 1 };
    expect((await S.admin.post(`/tickets/${t.id}/assign`, body)).status).toBe(403);
    expect((await S.techA1.post(`/tickets/${t.id}/assign`, body)).status).toBe(403);
    expect((await S.mgrB.post(`/tickets/${t.id}/assign`, body)).status).toBe(404);
  });

  test('teknisi harus aktif, berperan technician, dan milik vendor tiket: 422 INVALID_TECHNICIAN', async () => {
    const t = await mk('open');
    await prisma.user.update({ where: { id: W.techA2.id }, data: { isActive: false } });
    const kandidat = [W.techB1.id, W.techA2.id, W.mgrA.id, crypto.randomUUID()]; // vendor lain, nonaktif, bukan teknisi, tidak ada
    for (const technician_id of kandidat) {
      const res = await S.mgrA.post(`/tickets/${t.id}/assign`, { technician_id, version: 1 });
      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe('INVALID_TECHNICIAN');
    }
  });

  test('tidak bisa menugaskan setelah pengerjaan dimulai: 422 INVALID_TRANSITION', async () => {
    for (const status of ['in_progress', 'waiting_review', 'completed'] as const) {
      const t = await mk(status);
      const res = await S.mgrA.post(`/tickets/${t.id}/assign`, { technician_id: W.techA2.id, version: VERSION[status] });
      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe('INVALID_TRANSITION');
    }
  });
});

describe('state machine (skenario 4)', () => {
  test('transisi yang melompat atau mundur: 422 INVALID_TRANSITION', async () => {
    const open = await mk('open');
    for (const to of ['completed', 'in_progress', 'waiting_review', 'open']) {
      const res = await S.admin.post(`/tickets/${open.id}/transition`, { to, version: 1 });
      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe('INVALID_TRANSITION');
    }
  });

  test('menuju assigned lewat transition ditolak dengan petunjuk memakai /assign', async () => {
    const open = await mk('open');
    const res = await S.admin.post(`/tickets/${open.id}/transition`, { to: 'assigned', version: 1 });
    expect(res.status).toBe(422);
    expect(res.body.error.message).toContain('assign');
  });

  test('status akhir (completed, cancelled) tidak bisa diubah: 422 TICKET_READ_ONLY', async () => {
    for (const status of ['completed', 'cancelled'] as const) {
      const t = await mk(status);
      const res = await S.admin.post(`/tickets/${t.id}/transition`, { to: 'in_progress', version: VERSION[status] });
      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe('TICKET_READ_ONLY');
    }
  });

  test('peran yang salah: 403 FORBIDDEN', async () => {
    const review = await mk('waiting_review');
    const assigned = await mk('assigned');

    const cases: [Client, string, string, number][] = [
      [S.techA1, review.id, 'completed', 4],
      [S.admin, assigned.id, 'in_progress', 2],
      [S.mgrA, assigned.id, 'in_progress', 2],
      [S.techA1, assigned.id, 'cancelled', 2],
      [S.mgrA, assigned.id, 'cancelled', 2],
    ];
    for (const [client, id, to, version] of cases) {
      const res = await client.post(`/tickets/${id}/transition`, { to, note: 'catatan', version });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }
  });

  test('catatan wajib untuk rejected dan cancelled: 400 pada field note', async () => {
    const review = await mk('waiting_review');
    const open = await mk('open');
    const cases: [string, string, number, string?][] = [
      [review.id, 'rejected', 4],
      [review.id, 'rejected', 4, '   '],
      [open.id, 'cancelled', 1],
    ];
    for (const [id, to, version, note] of cases) {
      const res = await S.admin.post(`/tickets/${id}/transition`, { to, version, ...(note !== undefined ? { note } : {}) });
      expect(res.status).toBe(400);
      expect(res.body.error.details.map((d: any) => d.field)).toContain('note');
    }
  });

  test('teknisi lain dan vendor lain tidak bisa mengubah status: 404', async () => {
    const t = await mk('assigned');
    expect((await S.techA2.post(`/tickets/${t.id}/transition`, { to: 'in_progress', version: 2 })).status).toBe(404);
    expect((await S.mgrB.post(`/tickets/${t.id}/transition`, { to: 'in_progress', version: 2 })).status).toBe(404);
    expect((await S.techB1.post(`/tickets/${t.id}/transition`, { to: 'in_progress', version: 2 })).status).toBe(404);
  });
});

describe('konflik versi (skenario 5)', () => {
  test('admin mengubah data saat teknisi memegang versi lama: 409, tanpa efek samping, lalu berhasil setelah muat ulang', async () => {
    const t = await mk('assigned'); // version 2
    const before = await historyCount(t.id);
    expect((await S.admin.patch(`/tickets/${t.id}`, { version: 2, title: 'Judul diubah admin' })).body.data.version).toBe(3);

    const stale = await S.techA1.post(`/tickets/${t.id}/transition`, { to: 'in_progress', version: 2 });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('VERSION_CONFLICT');
    expect(stale.body.error.details[0].current_version).toBe(3);
    expect((await prisma.ticket.findUnique({ where: { id: t.id } }))!.status).toBe('assigned');
    expect(await historyCount(t.id)).toBe(before);

    const retry = await S.techA1.post(`/tickets/${t.id}/transition`, { to: 'in_progress', version: 3 });
    expect(retry.status).toBe(200);
    expect(retry.body.data.version).toBe(4);
  });

  test('penugasan dengan version usang: 409', async () => {
    const t = await mk('open');
    await S.admin.patch(`/tickets/${t.id}`, { version: 1, title: 'Sudah diubah' });
    const res = await S.mgrA.post(`/tickets/${t.id}/assign`, { technician_id: W.techA1.id, version: 1 });
    expect(res.status).toBe(409);
  });
});

describe('validasi input (skenario 9)', () => {
  test('transition: to tidak dikenal, version bukan angka, version hilang, catatan terlalu panjang: 400', async () => {
    const t = await mk('assigned');
    const bodies = [
      { to: 'ngawur', version: 2 },
      { to: 'in_progress', version: '2' },
      { to: 'in_progress' },
      { to: 'cancelled', note: 'x'.repeat(1001), version: 2 },
      {},
    ];
    for (const body of bodies) {
      const res = await S.admin.post(`/tickets/${t.id}/transition`, body);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(Array.isArray(res.body.error.details)).toBe(true);
    }
  });

  test('assign: technician_id hilang atau bukan uuid: 400', async () => {
    const t = await mk('open');
    expect((await S.mgrA.post(`/tickets/${t.id}/assign`, { version: 1 })).status).toBe(400);
    expect((await S.mgrA.post(`/tickets/${t.id}/assign`, { technician_id: 'bukan-uuid', version: 1 })).status).toBe(400);
  });

  test('ID tiket bukan uuid: 400 pada semua route bertanda ID', async () => {
    expect((await S.admin.post('/tickets/bukan-uuid/transition', { to: 'cancelled', version: 1 })).status).toBe(400);
    expect((await S.mgrA.post('/tickets/bukan-uuid/assign', { technician_id: W.techA1.id, version: 1 })).status).toBe(400);
    expect((await S.admin.get('/tickets/bukan-uuid/comments')).status).toBe(400);
  });
});

describe('komentar', () => {
  test('teknisi menulis komentar; daftar berurutan dari yang terlama dan bisa dipaginasi', async () => {
    const t = await mk('in_progress');
    const first = await S.techA1.post(`/tickets/${t.id}/comments`, { body: 'pertama' });
    expect(first.status).toBe(201);
    expect(first.body.data.user).toMatchObject({ id: W.techA1.id, role: 'technician' });
    await Bun.sleep(5);
    await S.mgrA.post(`/tickets/${t.id}/comments`, { body: 'kedua' });
    await Bun.sleep(5);
    await S.admin.post(`/tickets/${t.id}/comments`, { body: 'ketiga' });

    const list = await S.techA1.get(`/tickets/${t.id}/comments`);
    expect(list.body.data.map((c: any) => c.body)).toEqual(['pertama', 'kedua', 'ketiga']);
    expect(list.body.meta.total).toBe(3);

    const page2 = await S.techA1.get(`/tickets/${t.id}/comments?limit=1&page=2`);
    expect(page2.body.data.map((c: any) => c.body)).toEqual(['kedua']);
    expect(page2.body.meta).toEqual({ page: 2, limit: 1, total: 3 });
  });

  test('pihak di luar tiket tidak bisa membaca maupun menulis: 404', async () => {
    const t = await mk('in_progress');
    for (const outsider of [S.mgrB, S.techB1, S.techA2]) {
      expect((await outsider.get(`/tickets/${t.id}/comments`)).status).toBe(404);
      expect((await outsider.post(`/tickets/${t.id}/comments`, { body: 'menyusup' })).status).toBe(404);
    }
  });

  test('komentar kosong, hanya spasi, atau lebih dari 2000 karakter: 400', async () => {
    const t = await mk('in_progress');
    for (const body of ['', '   ', 'x'.repeat(2001)]) {
      expect((await S.techA1.post(`/tickets/${t.id}/comments`, { body })).status).toBe(400);
    }
  });

  test('tiket completed atau cancelled tidak menerima komentar baru: 422 TICKET_READ_ONLY', async () => {
    for (const status of ['completed', 'cancelled'] as const) {
      const t = await mk(status);
      const res = await S.admin.post(`/tickets/${t.id}/comments`, { body: 'Catatan akhir' });
      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe('TICKET_READ_ONLY');
    }
  });
});