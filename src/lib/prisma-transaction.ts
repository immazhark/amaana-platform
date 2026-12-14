import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";

const DEFAULT_MAX_ATTEMPTS = 3;

type DriverAdapterCause = { kind?: string; constraint?: { fields?: string[]; index?: string } };

// Prisma 7 runs COMMIT outside its error mapper: a serialization failure at commit
// arrives as the adapter's raw DriverAdapterError instead of P2034.
export function isPrismaSerializableConflict(error: unknown) {
  if (error instanceof Prisma.PrismaClientKnownRequestError) return error.code === "P2034";
  return error instanceof Error && error.name === "DriverAdapterError"
    && (error.cause as DriverAdapterCause | undefined)?.kind === "TransactionWriteConflict";
}

/** Fields or index named by a unique violation (P2002): Prisma 6 `meta.target`, Prisma 7 adapter constraint. Null if not P2002. */
export function uniqueConstraintTarget(error: unknown): string | null {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") return null;
  const target = error.meta?.target;
  if (target !== undefined) return Array.isArray(target) ? target.join(",") : String(target);
  const constraint = (error.meta?.driverAdapterError as { cause?: DriverAdapterCause } | undefined)?.cause?.constraint;
  return constraint?.fields?.join(",") ?? constraint?.index ?? "";
}

export async function withSerializableTransactionRetry<T>(
  operation: (tx: Prisma.TransactionClient) => Promise<T>,
  maxAttempts = DEFAULT_MAX_ATTEMPTS,
  beforeRetry?: (failedAttempts: number) => Promise<void>,
) {
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
    throw new RangeError("maxAttempts must be a positive integer");
  }

  let lastConflict: unknown;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      return await prisma.$transaction(operation, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    } catch (error) {
      if (!isPrismaSerializableConflict(error)) throw error;
      lastConflict = error;
      if (beforeRetry && attempt + 1 < maxAttempts) await beforeRetry(attempt + 1);
    }
  }

  throw lastConflict ?? new Error("Serializable transaction retry exhausted");
}
