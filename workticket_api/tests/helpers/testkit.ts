// Shared utilities for integration tests: database reset, data factories,
// and an HTTP client for a server running on a random port.
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { SignJWT } from 'jose';
import { app } from '../../src/app';
import { env } from '../../src/config/env';
import { prisma } from '../../src/config/prisma';
import { hashPassword } from '../../src/modules/auth/password';
import type { Role } from '../../src/modules/auth/tokens';
import type { TicketStatus } from '../../src/modules/tickets/state-machine';

export const PASSWORD = 'Password123!';

// ------------------------------- Database -------------------------------

const TABLES = [
  'sync_operations',
  'notifications',
  'attachments',
  'ticket_comments',
  'ticket_status_history',
  'tickets',
  'device_tokens',
  'refresh_tokens',
  'users',
  'vendors',
];

function assertTestDatabase() {
  const name = new URL(env.DATABASE_URL).pathname.replace('/', '');
  if (!name.endsWith('_test')) {
    throw new Error(`Menolak mengosongkan database "${name}": bukan database test.`);
  }
}

/** Clears all data tables (the _prisma_migrations table is left untouched). */
export async function resetDb() {
  assertTestDatabase();
  const list = TABLES.map((t) => `"${t}"`).join(', ');
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
}

// ------------------------------- Factory -------------------------------

let counter = 0;
let cachedHash: string | undefined;

export async function createVendor(name?: string) {
  counter++;
  return prisma.vendor.create({ data: { name: name ?? `Vendor Uji ${counter}` } });
}

export async function createUser(opts: {
  role: Role;
  vendorId?: string | null;
  email?: string;
  isActive?: boolean;
}) {
  counter++;
  cachedHash ??= await hashPassword(PASSWORD);
  return prisma.user.create({
    data: {
      email: opts.email ?? `pengguna${counter}@test.local`,
      passwordHash: cachedHash,
      fullName: `Pengguna ${counter}`,
      role: opts.role,
      vendorId: opts.vendorId ?? null,
      isActive: opts.isActive ?? true,
    },
  });
}

export function futureIso(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString();
}

/** Create a ticket directly in the database (bypassing the API) in any status, for the purpose of setting up a scenario. */
export async function createTicket(opts: {
  vendorId: string;
  createdById: string;
  assignedToId?: string | null;
  status?: TicketStatus;
  priority?: 'low' | 'medium' | 'high' | 'urgent';
  title?: string;
  version?: number;
}) {
  counter++;
  return prisma.ticket.create({
    data: {
      title: opts.title ?? `Tiket uji ${counter}`,
      createdById: opts.createdById,
      vendorId: opts.vendorId,
      assignedToId: opts.assignedToId ?? null,
      status: opts.status ?? 'open',
      priority: opts.priority ?? 'medium',
      version: opts.version ?? 1,
    },
  });
}

/** One admin, two vendors (A and B)—each with one vendor manager—and technicians: A1, A2, B1. */
export async function createWorld() {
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
export type World = Awaited<ReturnType<typeof createWorld>>;

// ------------------------------- HTTP -------------------------------

let server: Server | undefined;
let baseUrl = '';

export function startServer(): Promise<void> {
  return new Promise((resolve) => {
    server = app.listen(0, () => {
      const { port } = server!.address() as AddressInfo;
      baseUrl = `http://127.0.0.1:${port}/api/v1`;
      resolve();
    });
  });
}

export function stopServer() {
  server?.closeAllConnections?.();
  server?.close();
}

/** rawBody: send text as-is (for testing malformed JSON). */
export async function api(
  method: string,
  path: string,
  opts: { token?: string; body?: unknown; rawBody?: string } = {},
) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (opts.token) headers['Authorization'] = `Bearer ${opts.token}`;

  const res = await fetch(baseUrl + path, {
    method,
    headers,
    body: opts.rawBody ?? (opts.body === undefined ? undefined : JSON.stringify(opts.body)),
  });
  const text = await res.text();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const body: any = text ? JSON.parse(text) : null;
  return { status: res.status, body };
}

/** HTTP client with a specific token: as(token).post('/tickets', body). */
export function as(token: string) {
  return {
    get: (path: string) => api('GET', path, { token }),
    post: (path: string, body?: unknown) => api('POST', path, { token, body }),
    patch: (path: string, body?: unknown) => api('PATCH', path, { token, body }),
  };
}

/** Logs in and returns token data. Throws an error if the login fails. */
export async function tokensFor(email: string, password = PASSWORD) {
  const res = await api('POST', '/auth/login', { body: { email, password } });
  if (res.status !== 200) {
    throw new Error(`Login ${email} gagal: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return res.body.data as {
    access_token: string;
    refresh_token: string;
    user: { id: string; role: string; vendor_id: string | null };
  };
}

/** An access token that has expired (signed with the correct secret). */
export function expiredAccessToken(userId: string): Promise<string> {
  return new SignJWT({ role: 'admin', vendor_id: null })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(userId)
    .setIssuer('workticket-api')
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
    .sign(new TextEncoder().encode(env.JWT_ACCESS_SECRET));
}