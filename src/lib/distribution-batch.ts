import { validPublishableSummary } from "@/lib/fund-disbursement";
import { prisma } from "@/lib/prisma";
import { withSerializableTransactionRetry } from "@/lib/prisma-transaction";

export class BatchError extends Error {}

export const BATCH_STAGES = ["ALLOCATED", "DISTRIBUTION_REVIEWED", "CLOSED"] as const;
export type BatchStage = (typeof BATCH_STAGES)[number];
export const BATCH_STAGE_LABEL: Record<BatchStage, string> = {
  ALLOCATED: "Allocated to the next distribution",
  DISTRIBUTION_REVIEWED: "Distribution reviewed by the trustees",
  CLOSED: "Closed",
};
// One step forward only; a stage is never skipped or reversed (withdraw the batch instead).
export const nextStage = (stage: BatchStage): BatchStage | null => BATCH_STAGES[BATCH_STAGES.indexOf(stage) + 1] ?? null;

const SELF_PUBLISH = "A second staff member must publish this batch (two-person control).";

export async function createBatch(input: { fundId: string; label: string; windowStart: Date; windowEnd: Date }, actorId: string) {
  if (!(input.windowStart < input.windowEnd)) throw new BatchError("The window must end after it starts.");
  if (!validPublishableSummary(input.label)) throw new BatchError("The public label needs 10 to 400 characters and no contact details.");
  return withSerializableTransactionRetry(async tx => {
    if (!await tx.fund.findUnique({ where: { id: input.fundId }, select: { id: true } })) throw new BatchError("That fund does not exist.");
    const row = await tx.distributionBatch.create({ data: { ...input, createdById: actorId }, select: { id: true } });
    await tx.auditEvent.create({ data: { actorId, action: "batch.create", entityType: "DistributionBatch", entityId: row.id, metadata: { fundId: input.fundId } } });
    return row;
  });
}

export async function publishBatch(id: string, actorId: string, env: Record<string, string | undefined> = process.env) {
  return withSerializableTransactionRetry(async tx => {
    const row = await tx.distributionBatch.findUnique({ where: { id }, select: { publishedAt: true, withdrawnAt: true, createdById: true } });
    if (!row || row.publishedAt || row.withdrawnAt) throw new BatchError("Only an unpublished batch can be published.");
    const self = row.createdById === actorId;
    if (self && env.FUND_SPENDING_SOLE_OPERATOR !== "true") throw new BatchError(SELF_PUBLISH);
    await tx.distributionBatch.update({ where: { id }, data: { publishedAt: new Date() } });
    await tx.auditEvent.create({ data: { actorId, action: "batch.publish", entityType: "DistributionBatch", entityId: id, metadata: self ? { selfPublished: true } : {} } });
  });
}

export async function advanceBatch(id: string, actorId: string) {
  return withSerializableTransactionRetry(async tx => {
    const row = await tx.distributionBatch.findUnique({ where: { id }, select: { stage: true, publishedAt: true, withdrawnAt: true } });
    const next = row && row.publishedAt && !row.withdrawnAt ? nextStage(row.stage) : null;
    if (!row || !next) throw new BatchError("This batch cannot move to a further stage.");
    await tx.distributionBatch.update({ where: { id }, data: { stage: next } });
    await tx.auditEvent.create({ data: { actorId, action: "batch.advance", entityType: "DistributionBatch", entityId: id, metadata: { from: row.stage, to: next } } });
  });
}

export async function withdrawBatch(id: string, actorId: string) {
  await withSerializableTransactionRetry(async tx => {
    const changed = await tx.distributionBatch.updateMany({ where: { id, withdrawnAt: null }, data: { withdrawnAt: new Date() } });
    if (changed.count !== 1) throw new BatchError("This batch is already withdrawn or does not exist.");
    await tx.auditEvent.create({ data: { actorId, action: "batch.withdraw", entityType: "DistributionBatch", entityId: id, metadata: {} } });
  });
}

// What a donor may see: label and stage of the published, un-withdrawn batch for the donation's own fund whose window holds
// its capture time. Nothing else about the batch or anyone it reaches.
export async function batchStatusForDonation(donation: { status: string; fundId: string | null; capturedAt: Date | null }) {
  if (donation.status !== "CAPTURED" || !donation.fundId || !donation.capturedAt) return null;
  const batch = await prisma.distributionBatch.findFirst({
    where: { fundId: donation.fundId, publishedAt: { not: null }, withdrawnAt: null, windowStart: { lte: donation.capturedAt }, windowEnd: { gt: donation.capturedAt } },
    orderBy: { windowStart: "desc" },
    select: { label: true, stage: true },
  });
  return batch ? { label: batch.label, stage: batch.stage, stageLabel: BATCH_STAGE_LABEL[batch.stage] } : null;
}
