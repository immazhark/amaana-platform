-- Reviewer-written message shown to the applicant on their private tracking page (owner-approved 2 Dec 2026).
-- Additive only: two nullable columns, nothing backfilled. Existing requests keep NULL (no message).
ALTER TABLE "AssistanceRequest" ADD COLUMN "applicantMessage" TEXT;
ALTER TABLE "AssistanceRequest" ADD COLUMN "applicantMessageAt" TIMESTAMP(3);
