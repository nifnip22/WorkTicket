// The single PrismaClient instance in the application. Other modules (and seeds)
// import `prisma` from here. Prisma 7 uses a driver adapter for connections.
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../generated/prisma/client';
import { env } from './env';

const adapter = new PrismaPg({ connectionString: env.DATABASE_URL });

export const prisma = new PrismaClient({ adapter });