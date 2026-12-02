-- Staff-only data-rights request register (owner-approved 2 Dec 2026). Additive: new enums and one new table, no existing data touched.
CREATE TYPE "DataRightsKind" AS ENUM ('ACCESS', 'CORRECTION', 'ERASURE', 'GRIEVANCE', 'OTHER');
CREATE TYPE "DataRightsStatus" AS ENUM ('RECEIVED', 'IDENTITY_CHECKED', 'IN_PROGRESS', 'COMPLETED', 'REFUSED');

CREATE TABLE "DataRightsRequest" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "kind" "DataRightsKind" NOT NULL,
    "status" "DataRightsStatus" NOT NULL DEFAULT 'RECEIVED',
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "identityCheckedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "relatedReference" TEXT,
    "note" TEXT,
    "createdById" TEXT NOT NULL,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "DataRightsRequest_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "DataRightsRequest_reference_key" ON "DataRightsRequest"("reference");
CREATE INDEX "DataRightsRequest_status_dueAt_idx" ON "DataRightsRequest"("status", "dueAt");
