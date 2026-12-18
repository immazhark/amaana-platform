import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import type { PoolConfig } from "pg";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

// v6 used a 5 s connect timeout (pg has none) and read the pool size from `connection_limit`, which pg ignores.
export function pgPoolConfig(connectionString: string | undefined): PoolConfig {
  let limit = Number.NaN;
  try { limit = Number(new URL(connectionString ?? "").searchParams.get("connection_limit") ?? Number.NaN); } catch { /* build time: no URL */ }
  return { connectionString, connectionTimeoutMillis: 5_000, ...(Number.isInteger(limit) && limit > 0 ? { max: limit } : {}) };
}

export const prisma = globalForPrisma.prisma ?? new PrismaClient({ adapter: new PrismaPg(pgPoolConfig(process.env.DATABASE_URL)) });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
