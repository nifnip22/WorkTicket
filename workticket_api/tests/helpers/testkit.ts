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

export async function api(
  method: string,
  path: string,
  opts: { token?: string; body?: unknown } = {},
) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (opts.token) headers['Authorization'] = `Bearer ${opts.token}`;

  const res = await fetch(baseUrl + path, {
    method,
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const text = await res.text();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const body: any = text ? JSON.parse(text) : null;
  return { status: res.status, body };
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