-- Donor-facing distribution batch status (AF-BATCH-TRACK, owner-approved 2 Dec 2026). Additive: one enum and one table.
CREATE TYPE "DistributionBatchStage" AS ENUM ('ALLOCATED', 'DISTRIBUTION_REVIEWED', 'CLOSED');

CREATE TABLE "DistributionBatch" (
    "id" TEXT NOT NULL,
    "fundId" TEXT NOT NULL,
    "label" VARCHAR(400) NOT NULL,
    "windowStart" TIMESTAMP(3) NOT NULL,
    "windowEnd" TIMESTAMP(3) NOT NULL,
    "stage" "DistributionBatchStage" NOT NULL DEFAULT 'ALLOCATED',
    "publishedAt" TIMESTAMP(3),
    "withdrawnAt" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "DistributionBatch_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "DistributionBatch_fundId_publishedAt_windowStart_idx" ON "DistributionBatch"("fundId", "publishedAt", "windowStart");

ALTER TABLE "DistributionBatch" ADD CONSTRAINT "DistributionBatch_fundId_fkey" FOREIGN KEY ("fundId") REFERENCES "Fund"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DistributionBatch" ADD CONSTRAINT "DistributionBatch_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
