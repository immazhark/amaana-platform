import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ transaction: vi.fn(), update: vi.fn(), audit: vi.fn(), directUpdate: vi.fn(), directAudit: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  $transaction: mocks.transaction,
  distributionBatch: { updateMany: mocks.directUpdate },
  auditEvent: { create: mocks.directAudit },
} }));
import { withdrawBatch } from "./distribution-batch";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.update.mockResolvedValue({ count: 1 });
  mocks.directUpdate.mockResolvedValue({ count: 1 });
  mocks.transaction.mockImplementation(async work => work({
    distributionBatch: { updateMany: mocks.update }, auditEvent: { create: mocks.audit },
  }));
});

describe("distribution batch withdrawal transaction boundary", () => {
  it("withdraws and records the actor in the same serializable transaction", async () => {
    await withdrawBatch("synthetic-batch", "synthetic-operator");
    expect(mocks.transaction).toHaveBeenCalledExactlyOnceWith(expect.any(Function), { isolationLevel: "Serializable" });
    expect(mocks.update).toHaveBeenCalledExactlyOnceWith({
      where: { id: "synthetic-batch", withdrawnAt: null }, data: { withdrawnAt: expect.any(Date) },
    });
    expect(mocks.audit).toHaveBeenCalledExactlyOnceWith({ data: {
      actorId: "synthetic-operator", action: "batch.withdraw", entityType: "DistributionBatch", entityId: "synthetic-batch", metadata: {},
    } });
    expect(mocks.directUpdate).not.toHaveBeenCalled();
    expect(mocks.directAudit).not.toHaveBeenCalled();
  });

  it("propagates audit failure through the transaction so the database can roll back", async () => {
    const error = new Error("synthetic audit failure");
    mocks.audit.mockRejectedValue(error);
    await expect(withdrawBatch("synthetic-batch", "synthetic-operator")).rejects.toBe(error);
    expect(mocks.transaction).toHaveBeenCalledOnce();
    expect(mocks.directUpdate).not.toHaveBeenCalled();
  });

  it("does not record a successful withdrawal for an absent or withdrawn batch", async () => {
    mocks.update.mockResolvedValue({ count: 0 });
    await expect(withdrawBatch("synthetic-batch", "synthetic-operator")).rejects.toThrow("already withdrawn or does not exist");
    expect(mocks.audit).not.toHaveBeenCalled();
  });
});
