import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { app } from '../../src/app';
import { env } from '../../src/config/env';
import { prisma } from '../../src/config/prisma';

// 1x1 PNG valid (magic bytes: 89 50 4E 47)
const VALID_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);
// Minimum valid PDF header (magic bytes: %PDF-)
const VALID_PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');
// Windows PE (MZ...) executable header disguised as a .jpg file
const FAKE_EXE = Buffer.concat([Buffer.from([0x4d, 0x5a, 0x90, 0x00]), Buffer.from('not-an-image')]);

const TEST_PASSWORD = 'Password123!';

let server: Server;
let baseUrl: string;

let vendorAId: string;
let vendorBId: string;
let adminId: string;
let vendorAUserId: string;
let vendorBUserId: string;
let techAId: string;
let ticketId: string;

let adminToken: string;
let vendorAToken: string;
let vendorBToken: string;
let techAToken: string;

async function login(email: string): Promise<string> {
  const res = await fetch(`${baseUrl}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: TEST_PASSWORD }),
  });
  const body = (await res.json()) as { data?: { access_token?: string; accessToken?: string } };
  const token = body.data?.access_token ?? body.data?.accessToken;
  if (!token) throw new Error(`Gagal login untuk ${email}: ${JSON.stringify(body)}`);
  return token;
}

async function uploadFile(
  token: string,
  targetTicketId: string,
  fileBytes: Buffer,
  fileName: string,
  mimeHint: string,
  kind: 'before' | 'after' | 'document' = 'document',
) {
  const form = new FormData();
  form.append('file', new Blob([fileBytes], { type: mimeHint }), fileName);
  form.append('kind', kind);

  return fetch(`${baseUrl}/api/v1/tickets/${targetTicketId}/attachments`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
}

describe('Fase 4 — File Storage & Attachments (Skenario 6)', () => {
  beforeAll(async () => {
    server = app.listen(0);
    const { port } = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${port}`;

    const suffix = randomUUID().slice(0, 8);
    const passwordHash = await Bun.password.hash(TEST_PASSWORD, { algorithm: 'argon2id' });

    const vendorA = await prisma.vendor.create({ data: { name: `Vendor A ${suffix}` } });
    const vendorB = await prisma.vendor.create({ data: { name: `Vendor B ${suffix}` } });
    vendorAId = vendorA.id;
    vendorBId = vendorB.id;

    const adminEmail = `att-admin-${suffix}@test.local`;
    const vendorAEmail = `att-vendora-${suffix}@test.local`;
    const vendorBEmail = `att-vendorb-${suffix}@test.local`;
    const techAEmail = `att-techa-${suffix}@test.local`;

    const admin = await prisma.user.create({
      data: { email: adminEmail, passwordHash, fullName: 'Admin Test', role: 'admin' },
    });
    const vendorAUser = await prisma.user.create({
      data: { email: vendorAEmail, passwordHash, fullName: 'Vendor A', role: 'vendor', vendorId: vendorAId },
    });
    const vendorBUser = await prisma.user.create({
      data: { email: vendorBEmail, passwordHash, fullName: 'Vendor B', role: 'vendor', vendorId: vendorBId },
    });
    const techA = await prisma.user.create({
      data: { email: techAEmail, passwordHash, fullName: 'Tech A', role: 'technician', vendorId: vendorAId },
    });

    adminId = admin.id;
    vendorAUserId = vendorAUser.id;
    vendorBUserId = vendorBUser.id;
    techAId = techA.id;

    const ticket = await prisma.ticket.create({
      data: {
        title: `Tiket Uji Lampiran ${suffix}`,
        status: 'in_progress',
        createdById: adminId,
        vendorId: vendorAId,
        assignedToId: techAId,
      },
    });
    ticketId = ticket.id;

    [adminToken, vendorAToken, vendorBToken, techAToken] = await Promise.all([
      login(adminEmail),
      login(vendorAEmail),
      login(vendorBEmail),
      login(techAEmail),
    ]);
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));

    if (ticketId) {
      await rm(path.resolve(env.UPLOAD_DIR, 'tickets', ticketId), { recursive: true, force: true });
    }

    if (ticketId) await prisma.ticket.deleteMany({ where: { id: ticketId } });
    await prisma.user.deleteMany({
      where: { id: { in: [adminId, vendorAUserId, vendorBUserId, techAId].filter(Boolean) } },
    });
    await prisma.vendor.deleteMany({
      where: { id: { in: [vendorAId, vendorBId].filter(Boolean) } },
    });
  });

  it('menolak file .exe atau palsu yang disamarkan menjadi .jpg dengan 415', async () => {
    const res = await uploadFile(techAToken, ticketId, FAKE_EXE, 'malware.jpg', 'image/jpeg', 'before');
    expect(res.status).toBe(415);

    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
  });

  it('menolak foto melebihi 5 MB dengan 413', async () => {
    const oversizedPng = Buffer.concat([VALID_PNG, Buffer.alloc(5 * 1024 * 1024 + 1024)]);
    const res = await uploadFile(techAToken, ticketId, oversizedPng, 'besar.png', 'image/png', 'before');
    expect(res.status).toBe(413);

    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('menolak unggah oleh pengguna tanpa hak (vendor lain) dengan 403', async () => {
    const res = await uploadFile(vendorBToken, ticketId, VALID_PNG, 'ilegal.png', 'image/png', 'before');
    expect(res.status).toBe(403);

    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe('FORBIDDEN');
  });

  it('menolak transisi in_progress -> waiting_review (422) jika belum ada lampiran berjenis after', async () => {
    const beforeRes = await uploadFile(techAToken, ticketId, VALID_PDF, 'awal.pdf', 'application/pdf', 'before');
    expect(beforeRes.status).toBe(201);

    const transRes = await fetch(`${baseUrl}/api/v1/tickets/${ticketId}/transition`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${techAToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ to: 'waiting_review', version: 1 }),
    });
    expect(transRes.status).toBe(422);

    const body = (await transRes.json()) as { error: { code: string } };
    expect(body.error.code).toBe('AFTER_ATTACHMENT_REQUIRED');
  });

  it('berhasil unggah foto after, tampil di detail tiket, bisa diunduh pihak berhak, ditolak 403 pihak lain, dan lolos transisi waiting_review', async () => {
    const uploadRes = await uploadFile(techAToken, ticketId, VALID_PNG, 'selesai.png', 'image/png', 'after');
    expect(uploadRes.status).toBe(201);

    const uploadBody = (await uploadRes.json()) as { data: { id: string; kind: string; download_url: string } };
    const attachmentId = uploadBody.data.id;
    expect(uploadBody.data.kind).toBe('after');

    const detailRes = await fetch(`${baseUrl}/api/v1/tickets/${ticketId}`, {
      headers: { Authorization: `Bearer ${vendorAToken}` },
    });
    expect(detailRes.status).toBe(200);
    const detailBody = (await detailRes.json()) as { data: { attachments: { id: string }[] } };
    expect(detailBody.data.attachments.some((a) => a.id === attachmentId)).toBe(true);

    const dlOk = await fetch(`${baseUrl}/api/v1/attachments/${attachmentId}/download`, {
      headers: { Authorization: `Bearer ${vendorAToken}` },
    });
    expect(dlOk.status).toBe(200);
    const downloaded = Buffer.from(await dlOk.arrayBuffer());
    expect(downloaded.equals(VALID_PNG)).toBe(true);

    const dlForbidden = await fetch(`${baseUrl}/api/v1/attachments/${attachmentId}/download`, {
      headers: { Authorization: `Bearer ${vendorBToken}` },
    });
    expect(dlForbidden.status).toBe(403);

    const transRes = await fetch(`${baseUrl}/api/v1/tickets/${ticketId}/transition`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${techAToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ to: 'waiting_review', version: 1 }),
    });
    expect(transRes.status).toBe(200);

    const delForbidden = await fetch(`${baseUrl}/api/v1/attachments/${attachmentId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${vendorAToken}` },
    });
    expect(delForbidden.status).toBe(403);

    const delOk = await fetch(`${baseUrl}/api/v1/attachments/${attachmentId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${techAToken}` },
    });
    expect(delOk.status).toBe(204);

    const dlAfterDelete = await fetch(`${baseUrl}/api/v1/attachments/${attachmentId}/download`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(dlAfterDelete.status).toBe(404);
  });
});