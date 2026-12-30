import { Prisma } from "@prisma/client";
import { expect } from "vitest";

// Proves the database refuses a delete because of one of the named foreign keys, and that the protected rows are unchanged.
// A refused RESTRICT delete is SQLSTATE 23503 up to PostgreSQL 17 (Prisma P2003) and 23001 from 18, which Prisma 6 does not map.
export async function expectDeleteRefused(tx: Prisma.TransactionClient, constraints: string[], records: () => Promise<unknown[]>, remove: () => Promise<unknown>) {
  const before = await records();
  expect(before.length, "the fixture must hold protected rows").toBeGreaterThan(0);
  await tx.$executeRaw`SAVEPOINT before_delete`;
  const error = await remove().then(() => null, (reason: unknown) => reason);
  expect(error, "the database accepted a delete it must refuse").toBeInstanceOf(Error);
  const { message } = error as Error;
  const refusedByForeignKey = error instanceof Prisma.PrismaClientKnownRequestError
    ? error.code === "P2003"
    : error instanceof Prisma.PrismaClientUnknownRequestError && /code: "23001"/.test(message);
  expect(refusedByForeignKey, message).toBe(true);
  expect(constraints.some(name => message.includes(name)), message).toBe(true);
  await tx.$executeRaw`ROLLBACK TO SAVEPOINT before_delete`;
  expect(await records()).toEqual(before);
}
