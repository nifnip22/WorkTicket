// Populating demo data. SAFE TO RUN MULTIPLE TIMES: all rows use fixed IDs
// and upsert operations, so re-running will not duplicate data or
// consume additional ticket numbers. Run: bun run db:seed
import { env } from '../src/config/env';
import { prisma } from '../src/config/prisma';

if (env.NODE_ENV === 'production') {
  throw new Error('Seed demo tidak boleh dijalankan di production');
}

// Demo password (for development purposes only). Can be changed via SEED_PASSWORD in .env.
const DEMO_PASSWORD = process.env.SEED_PASSWORD ?? 'Password123!';

type Role = 'admin' | 'vendor' | 'technician';
type Status =
  | 'open'
  | 'assigned'
  | 'in_progress'
  | 'waiting_review'
  | 'completed'
  | 'rejected'
  | 'cancelled';
type Priority = 'low' | 'medium' | 'high' | 'urgent';

// The ID remains in UUID format to ensure the seed is idempotent.
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000);
const daysAhead = (d: number) => new Date(Date.now() + d * 86_400_000);

const V1 = uid(1);
const V2 = uid(2);
const ADMIN = uid(11);
const VENDOR_MANAGER: Record<string, string> = { [V1]: uid(12), [V2]: uid(13) };
const TECH1 = uid(14);
const TECH2 = uid(15);
const TECH3 = uid(16);
const TECH4 = uid(17);

const vendors = [
  {
    id: V1,
    name: 'PT Sinar Teknik Mandiri',
    contactEmail: 'kontak@sinarteknik.test',
    contactPhone: '0542-000001',
    address: 'Jl. Contoh No. 1, Balikpapan',
  },
  {
    id: V2,
    name: 'CV Bangun Jaya Servis',
    contactEmail: 'kontak@bangunjaya.test',
    contactPhone: '0542-000002',
    address: 'Jl. Contoh No. 2, Samarinda',
  },
];

const users: { id: string; email: string; fullName: string; role: Role; vendorId: string | null }[] = [
  { id: ADMIN, email: 'admin@workticket.test', fullName: 'Admin WorkTicket', role: 'admin', vendorId: null },
  { id: uid(12), email: 'vendor@workticket.test', fullName: 'Manajer Sinar Teknik', role: 'vendor', vendorId: V1 },
  { id: uid(13), email: 'vendor2@workticket.test', fullName: 'Manajer Bangun Jaya', role: 'vendor', vendorId: V2 },
  { id: TECH1, email: 'teknisi@workticket.test', fullName: 'Teknisi Satu', role: 'technician', vendorId: V1 },
  { id: TECH2, email: 'teknisi2@workticket.test', fullName: 'Teknisi Dua', role: 'technician', vendorId: V1 },
  { id: TECH3, email: 'teknisi3@workticket.test', fullName: 'Teknisi Tiga', role: 'technician', vendorId: V2 },
  { id: TECH4, email: 'teknisi4@workticket.test', fullName: 'Teknisi Empat', role: 'technician', vendorId: V2 },
];

// The sequence of statuses a ticket goes through until its final status.
const PATHS: Record<Status, Status[]> = {
  open: ['open'],
  assigned: ['open', 'assigned'],
  in_progress: ['open', 'assigned', 'in_progress'],
  waiting_review: ['open', 'assigned', 'in_progress', 'waiting_review'],
  completed: ['open', 'assigned', 'in_progress', 'waiting_review', 'completed'],
  rejected: ['open', 'assigned', 'in_progress', 'waiting_review', 'rejected'],
  cancelled: ['open', 'cancelled'],
};

const tickets: {
  n: number;
  title: string;
  description: string;
  category: string;
  locationText: string;
  priority: Priority;
  status: Status;
  vendorId: string;
  assignedToId: string | null;
  dueInDays: number;
  ageDays: number;
}[] = [
  { n: 1, title: 'AC ruang server tidak dingin', description: 'Suhu ruang server naik sejak pagi.', category: 'AC', locationText: 'Gedung A, Lantai 3', priority: 'high', status: 'open', vendorId: V1, assignedToId: null, dueInDays: 2, ageDays: 1 },
  { n: 2, title: 'Lampu koridor lantai 2 mati', description: 'Tiga lampu koridor tidak menyala.', category: 'Listrik', locationText: 'Gedung B, Lantai 2', priority: 'medium', status: 'open', vendorId: V2, assignedToId: null, dueInDays: 5, ageDays: 1 },
  { n: 3, title: 'Genset tidak mau menyala', description: 'Genset gagal start saat uji mingguan.', category: 'Genset', locationText: 'Ruang genset', priority: 'urgent', status: 'assigned', vendorId: V1, assignedToId: TECH1, dueInDays: 1, ageDays: 2 },
  { n: 4, title: 'Pengecatan ulang area parkir', description: 'Marka dan cat dinding parkir mulai pudar.', category: 'Sipil', locationText: 'Parkir basement', priority: 'low', status: 'assigned', vendorId: V2, assignedToId: TECH3, dueInDays: 10, ageDays: 3 },
  { n: 5, title: 'Perbaikan jaringan LAN ruang meeting', description: 'Koneksi kabel putus-putus di ruang meeting.', category: 'Jaringan', locationText: 'Gedung A, Lantai 1', priority: 'high', status: 'in_progress', vendorId: V1, assignedToId: TECH2, dueInDays: 3, ageDays: 4 },
  { n: 6, title: 'Penggantian filter dispenser', description: 'Filter air sudah melewati masa pakai.', category: 'Plumbing', locationText: 'Pantry lantai 2', priority: 'medium', status: 'in_progress', vendorId: V2, assignedToId: TECH4, dueInDays: 4, ageDays: 4 },
  { n: 7, title: 'Servis rutin APAR', description: 'Pemeriksaan dan penandaan seluruh APAR.', category: 'Keselamatan', locationText: 'Seluruh gedung', priority: 'medium', status: 'waiting_review', vendorId: V1, assignedToId: TECH1, dueInDays: 2, ageDays: 6 },
  { n: 8, title: 'Pemasangan CCTV gudang', description: 'Dua kamera baru di pintu masuk gudang.', category: 'Keamanan', locationText: 'Gudang belakang', priority: 'low', status: 'completed', vendorId: V2, assignedToId: TECH3, dueInDays: -2, ageDays: 12 },
  { n: 9, title: 'Perbaikan pintu otomatis lobi', description: 'Pintu tersangkut saat menutup.', category: 'Mekanikal', locationText: 'Lobi utama', priority: 'high', status: 'rejected', vendorId: V1, assignedToId: TECH2, dueInDays: 1, ageDays: 8 },
  { n: 10, title: 'Pengecekan panel listrik', description: 'Pengecekan berkala panel distribusi.', category: 'Listrik', locationText: 'Ruang panel', priority: 'low', status: 'cancelled', vendorId: V2, assignedToId: null, dueInDays: 7, ageDays: 9 },
];

const comments = [
  { n: 1, ticketN: 5, userId: TECH2, body: 'Kabel LAN sudah diganti, tinggal pengujian jaringan.' },
  { n: 2, ticketN: 5, userId: ADMIN, body: 'Mohon kabari bila pengujian selesai.' },
  { n: 3, ticketN: 7, userId: TECH1, body: 'Seluruh APAR sudah diperiksa dan ditandai.' },
  { n: 4, ticketN: 9, userId: ADMIN, body: 'Pintu masih tersangkut saat ditutup, mohon dicek ulang.' },
];

// Who carries out each transition (following the role rules in the Guide).
function actorFor(to: Status, vendorId: string, assignedToId: string | null): string {
  if (to === 'assigned') return VENDOR_MANAGER[vendorId]!;
  if (to === 'in_progress' || to === 'waiting_review') return assignedToId ?? ADMIN;
  return ADMIN; // open, completed, rejected, cancelled
}

function noteFor(to: Status): string | null {
  if (to === 'rejected') return 'Foto bukti kurang jelas, mohon ulangi pengerjaan.';
  if (to === 'cancelled') return 'Dibatalkan: pekerjaan sudah ditangani tim internal.';
  return null;
}

async function main() {
  const passwordHash = await Bun.password.hash(DEMO_PASSWORD, { algorithm: 'argon2id' });

  for (const v of vendors) {
    await prisma.vendor.upsert({ where: { id: v.id }, update: {}, create: v });
  }

  for (const u of users) {
    await prisma.user.upsert({
      where: { email: u.email },
      update: {},
      create: { ...u, passwordHash },
    });
  }

  for (const t of tickets) {
    const ticketId = uid(100 + t.n);
    const createdAt = daysAgo(t.ageDays);
    const path = PATHS[t.status];

    // ticketNumber is intentionally left blank: it is generated automatically by the database.
    await prisma.ticket.upsert({
      where: { id: ticketId },
      update: {},
      create: {
        id: ticketId,
        title: t.title,
        description: t.description,
        category: t.category,
        locationText: t.locationText,
        priority: t.priority,
        status: t.status,
        dueAt: daysAhead(t.dueInDays),
        createdById: ADMIN,
        vendorId: t.vendorId,
        assignedToId: t.assignedToId,
        version: path.length,
        createdAt,
      },
    });

    for (let i = 0; i < path.length; i++) {
      const to = path[i]!;
      const historyId = uid(1000 + t.n * 10 + i);
      await prisma.ticketStatusHistory.upsert({
        where: { id: historyId },
        update: {},
        create: {
          id: historyId,
          ticketId,
          fromStatus: i === 0 ? null : path[i - 1]!,
          toStatus: to,
          changedById: actorFor(to, t.vendorId, t.assignedToId),
          note: noteFor(to),
          createdAt: new Date(createdAt.getTime() + i * 3_600_000),
        },
      });
    }
  }

  for (const c of comments) {
    await prisma.ticketComment.upsert({
      where: { id: uid(2000 + c.n) },
      update: {},
      create: { id: uid(2000 + c.n), ticketId: uid(100 + c.ticketN), userId: c.userId, body: c.body },
    });
  }

  console.log(
    `Seed selesai: ${vendors.length} vendor, ${users.length} pengguna, ${tickets.length} tiket. ` +
      'Password demo: nilai SEED_PASSWORD, atau Password123! bila tidak diisi.',
  );
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (err) => {
    console.error(err);
    await prisma.$disconnect();
    process.exit(1);
  });