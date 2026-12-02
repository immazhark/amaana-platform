-- Self-service receipt recovery (owner-approved 2 Dec 2026). Additive: three nullable columns, nothing backfilled.
-- The nonce is not a secret on its own; the emailed one-time code is an HMAC over it and is never stored.
ALTER TABLE "Donation" ADD COLUMN "recoveryNonce" TEXT;
ALTER TABLE "Donation" ADD COLUMN "recoveryExpiresAt" TIMESTAMP(3);
ALTER TABLE "Donation" ADD COLUMN "recoveryRequestedAt" TIMESTAMP(3);
