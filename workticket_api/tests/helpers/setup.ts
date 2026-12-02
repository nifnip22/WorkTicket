// Executed by Bun BEFORE all tests (see bunfig.toml).
// 1) Refuses to run if the database is not a test database (tests truncate tables!).
// 2) Applies migrations to the test database.
//
// `bun test` automatically sets NODE_ENV=test, causing Bun to load .env.test
// (setting DATABASE_URL to workticket_test), with these values ​​overriding those in .env.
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