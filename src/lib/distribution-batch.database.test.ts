import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { advanceBatch, batchStatusForDonation, createBatch, publishBatch, withdrawBatch } from "@/lib/distribution-batch";
import { prisma } from "@/lib/prisma";

describe.skipIf(process.env.AMAANA_DATABASE_TESTS !== "true")("distribution batch PostgreSQL", () => {
  beforeAll(() => {
    const raw = process.env.DATABASE_URL;
    const refused = () => new Error("Batch tests require the disposable loopback amaana PostgreSQL database");
    if (!raw || process.env.CI !== "true") throw refused();
    const url = new URL(raw);
    if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || url.pathname !== "/amaana") throw refused();
  });
  afterAll(async () => { await prisma.$disconnect(); });

  it("shows donors only a published, un-withdrawn batch of their fund whose window holds their capture", async () => {
    const tag = "batch-" + randomUUID();
    const maker = await prisma.user.create({ data: { name: "Synthetic maker", email: tag + "-a@example.invalid" } });
    const checker = await prisma.user.create({ data: { name: "Synthetic checker", email: tag + "-b@example.invalid" } });
    const fund = await prisma.fund.create({ data: { slug: tag, name: "Synthetic fund", summary: "Synthetic" } });
    const other = await prisma.fund.create({ data: { slug: tag + "-o", name: "Other synthetic fund", summary: "Synthetic" } });
    try {
      const gift = (fundId: string, at: string, status = "CAPTURED") => ({ status, fundId, capturedAt: new Date(at) });
      const { id } = await createBatch({ fundId: fund.id, label: "Synthetic relief batch for testing", windowStart: new Date("2026-03-01T00:00:00Z"), windowEnd: new Date("2026-04-01T00:00:00Z") }, maker.id);
      expect(await batchStatusForDonation(gift(fund.id, "2026-03-10T00:00:00Z"))).toBeNull(); // unpublished
      await expect(publishBatch(id, maker.id, {})).rejects.toThrow("second staff member");
      await publishBatch(id, checker.id, {});
      expect(await batchStatusForDonation(gift(fund.id, "2026-03-10T00:00:00Z"))).toMatchObject({ stage: "ALLOCATED" });
      expect(await batchStatusForDonation(gift(fund.id, "2026-04-01T00:00:00Z"))).toBeNull(); // window end is exclusive
      expect(await batchStatusForDonation(gift(other.id, "2026-03-10T00:00:00Z"))).toBeNull();
      expect(await batchStatusForDonation(gift(fund.id, "2026-03-10T00:00:00Z", "FAILED"))).toBeNull();
      // An overlapping published window is ambiguous, even with a different start.
      // Withdrawal of the overlapping batch restores the unique eligible status.
      const overlap = await createBatch({
        fundId: fund.id, label: "Synthetic overlapping distribution",
        windowStart: new Date("2026-03-05T00:00:00Z"), windowEnd: new Date("2026-03-15T00:00:00Z"),
      }, maker.id);
      await publishBatch(overlap.id, checker.id, {});
      expect(await batchStatusForDonation(gift(fund.id, "2026-03-10T00:00:00Z"))).toBeNull();
      expect(await batchStatusForDonation(gift(fund.id, "2026-03-02T00:00:00Z"))).toMatchObject({ stage: "ALLOCATED" });
      await withdrawBatch(overlap.id, checker.id);
      expect(await batchStatusForDonation(gift(fund.id, "2026-03-10T00:00:00Z"))).toMatchObject({ stage: "ALLOCATED" });
      await advanceBatch(id, checker.id);
      expect(await batchStatusForDonation(gift(fund.id, "2026-03-10T00:00:00Z"))).toMatchObject({ stage: "DISTRIBUTION_REVIEWED" });
      // A nonexistent actor makes the audit FK fail after the update. The entire
      // transaction must roll back rather than silently withdrawing the batch.
      await expect(withdrawBatch(id, randomUUID())).rejects.toThrow();
      expect(await prisma.distributionBatch.findUnique({ where: { id }, select: { withdrawnAt: true } })).toEqual({ withdrawnAt: null });
      expect(await batchStatusForDonation(gift(fund.id, "2026-03-10T00:00:00Z"))).toMatchObject({ stage: "DISTRIBUTION_REVIEWED" });
      await advanceBatch(id, checker.id);
      expect(await batchStatusForDonation(gift(fund.id, "2026-03-01T00:00:00Z"))).toEqual({
        label: "Synthetic relief batch for testing", stage: "CLOSED", stageLabel: "Closed",
      });
      await expect(advanceBatch(id, checker.id)).rejects.toThrow();
      expect(await batchStatusForDonation(gift(fund.id, "2026-02-28T23:59:59.999Z"))).toBeNull();
      await withdrawBatch(id, checker.id);
      expect(await batchStatusForDonation(gift(fund.id, "2026-03-10T00:00:00Z"))).toBeNull();
      await expect(advanceBatch(id, checker.id)).rejects.toThrow();
    } finally {
      await prisma.auditEvent.deleteMany({ where: { actorId: { in: [maker.id, checker.id] } } });
      await prisma.distributionBatch.deleteMany({ where: { fundId: { in: [fund.id, other.id] } } });
      await prisma.fund.deleteMany({ where: { id: { in: [fund.id, other.id] } } });
      await prisma.user.deleteMany({ where: { id: { in: [maker.id, checker.id] } } });
    }
  });
});
