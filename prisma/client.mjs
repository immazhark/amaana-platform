// Shared Prisma 7 client factory for seeds and scripts (Node 22.18+ strips the generated TypeScript types).
import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient } from '../src/generated/prisma/client.ts';

export { Prisma };

export function createPrismaClient(options = {}) {
  const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5_000 });
  return new PrismaClient({ adapter, ...options });
}
