// Executed by Bun BEFORE all tests (see bunfig.toml).
// 1) Refuses to run if the database is not a test database (tests truncate tables!).
// 2) Applies migrations to the test database.
// 3) Refuses to run if UPLOAD_DIR is not a temp/test directory, then cleans it.
//
// `bun test` automatically sets NODE_ENV=test, causing Bun to load .env.test
// (setting DATABASE_URL to workticket_test), with these values overriding those in .env.
import { rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { env } from '../../src/config/env';

const dbName = new URL(env.DATABASE_URL).pathname.replace('/', '');
if (!dbName.endsWith('_test')) {
  throw new Error(
    `Test ditolak: database "${dbName}" bukan database test (namanya harus berakhiran _test). ` +
      'Periksa DATABASE_URL di .env.test.',
  );
}

// DATABASE_URL is explicitly passed to the Prisma process to ensure it points to the test database.
const migrate = Bun.spawnSync([process.execPath, 'x', '--bun', 'prisma', 'migrate', 'deploy'], {
  cwd: process.cwd(),
  env: { ...process.env, DATABASE_URL: env.DATABASE_URL },
  stdout: 'pipe',
  stderr: 'pipe',
});

if (migrate.exitCode !== 0) {
  throw new Error(`Migrasi database test gagal:\n${migrate.stderr.toString()}${migrate.stdout.toString()}`);
}

const resolvedUploadDir = path.resolve(env.UPLOAD_DIR);
const tmpBase = path.resolve(os.tmpdir());
const tmpPrefix = tmpBase.endsWith(path.sep) ? tmpBase : `${tmpBase}${path.sep}`;
const isSafeTempDir =
  resolvedUploadDir.startsWith(tmpPrefix) || resolvedUploadDir.endsWith('_test');

if (!isSafeTempDir) {
  throw new Error(
    `Test ditolak: UPLOAD_DIR "${resolvedUploadDir}" bukan folder sementara/test. ` +
      'Arahkan UPLOAD_DIR di .env.test ke dalam /tmp/... atau akhiri dengan _test.',
  );
}

rmSync(resolvedUploadDir, { recursive: true, force: true });