import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const transaction = vi.hoisted(() => vi.fn());
vi.mock("./prisma", () => ({ prisma: { $transaction: transaction } }));

import { isPrismaSerializableConflict, uniqueConstraintTarget, withSerializableTransactionRetry } from "./prisma-transaction";

const conflict = () => new Prisma.PrismaClientKnownRequestError("Synthetic serializable conflict", { code: "P2034", clientVersion: "test" });

describe("serializable transaction retry", () => {
  beforeEach(() => vi.resetAllMocks());

  it("lets a competing transaction finish before the next attempt rechecks the domain invariant", async () => {
    let winnerCommitted = false;
    const refused = new Error("capacity_full");
    transaction.mockImplementation(async (operation: () => Promise<never>, options: { isolationLevel: string }) => {
      expect(options.isolationLevel).toBe("Serializable");
      if (!winnerCommitted) throw conflict();
      return operation();
    });
    const beforeRetry = vi.fn(async () => { winnerCommitted = true; });
    await expect(withSerializableTransactionRetry(async () => { throw refused; }, 5, beforeRetry)).rejects.toBe(refused);
    expect(transaction).toHaveBeenCalledTimes(2);
    expect(beforeRetry.mock.calls).toEqual([[1]]);
  });

  it("keeps the existing default of three attempts and immediately propagates non-conflict errors", async () => {
    const failure = conflict();
    transaction.mockRejectedValue(failure);
    await expect(withSerializableTransactionRetry(async () => undefined)).rejects.toBe(failure);
    expect(transaction).toHaveBeenCalledTimes(3);
    transaction.mockClear();
    const invalid = new Error("invalid");
    transaction.mockRejectedValue(invalid);
    const beforeRetry = vi.fn(async () => undefined);
    await expect(withSerializableTransactionRetry(async () => undefined, 5, beforeRetry)).rejects.toBe(invalid);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(beforeRetry).not.toHaveBeenCalled();
  });

  it("bounds persistent contention and never waits after the last attempt", async () => {
    const failure = conflict();
    transaction.mockRejectedValue(failure);
    const beforeRetry = vi.fn(async () => undefined);
    await expect(withSerializableTransactionRetry(async () => undefined, 5, beforeRetry)).rejects.toBe(failure);
    expect(transaction).toHaveBeenCalledTimes(5);
    expect(beforeRetry.mock.calls).toEqual([[1], [2], [3], [4]]);
  });

  // Prisma 7 runs COMMIT outside its error mapper, so a serialization failure at
  // commit arrives as the adapter's raw DriverAdapterError, not as P2034.
  it("retries a commit-time write conflict raised by the driver adapter", async () => {
    const commitConflict = Object.assign(new Error("TransactionWriteConflict"), {
      name: "DriverAdapterError", cause: { kind: "TransactionWriteConflict", originalCode: "40001" },
    });
    expect(isPrismaSerializableConflict(commitConflict)).toBe(true);
    transaction.mockRejectedValueOnce(commitConflict).mockResolvedValueOnce("committed");
    await expect(withSerializableTransactionRetry(async () => "unused")).resolves.toBe("committed");
    expect(transaction).toHaveBeenCalledTimes(2);
    const other = Object.assign(new Error("other"), { name: "DriverAdapterError", cause: { kind: "UniqueConstraintViolation" } });
    expect(isPrismaSerializableConflict(other)).toBe(false);
  });
});

describe("unique constraint target", () => {
  const p2002 = (meta: Record<string, unknown>) => new Prisma.PrismaClientKnownRequestError("Synthetic unique", { code: "P2002", clientVersion: "test", meta });

  it("reads the Prisma 6 target and the Prisma 7 adapter constraint", () => {
    expect(uniqueConstraintTarget(p2002({ target: ["transferReference"] }))).toBe("transferReference");
    expect(uniqueConstraintTarget(p2002({ driverAdapterError: { cause: { constraint: { index: "Donation_transferReference_key" } } } }))).toBe("Donation_transferReference_key");
    expect(uniqueConstraintTarget(p2002({ driverAdapterError: { cause: { constraint: { fields: ["slug", "groupKey"] } } } }))).toBe("slug,groupKey");
    expect(uniqueConstraintTarget(p2002({}))).toBe("");
    expect(uniqueConstraintTarget(new Error("not prisma"))).toBeNull();
  });
});
