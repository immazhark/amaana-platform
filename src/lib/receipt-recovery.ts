import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { createReceiptToken, hashReceiptToken } from "@/lib/donations";
import { privateDonationAcknowledgementPath } from "@/lib/private-donation-ack";
import { withSerializableTransactionRetry } from "@/lib/prisma-transaction";

/**
 * Self-service recovery of a donor's private acknowledgement link (AF-RECEIPTS stage 2).
 *
 * The donor proves control of the email recorded on the donation. We email a one-time code that is NOT stored anywhere: it is
 * an HMAC over a non-secret nonce kept on the donation, computed again when the email is rendered and when it is redeemed.
 * Requesting never disturbs the current link; only redeeming rotates it, and the nonce is cleared in the same atomic update,
 * so a code works once. The result is an acknowledgement link only, never a tax certificate.
 */
export const RECOVERY_TTL_MS = 30 * 60 * 1000;
export const RECOVERY_COOLDOWN_MS = 2 * 60 * 1000;

const ELIGIBLE_STATUSES = new Set(["CAPTURED", "PENDING_VERIFICATION", "REFUNDED"]);

function pepper() {
  const value = process.env.DONATION_TOKEN_PEPPER;
  if (!value && process.env.NODE_ENV === "production") throw new Error("Donation token pepper is not configured");
  return value ?? "development-only";
}

export function recoveryCode(reference: string, nonce: string, expiresAtMs: number) {
  return createHmac("sha256", pepper()).update(`receipt-recovery:${reference}:${nonce}:${expiresAtMs}`).digest("base64url");
}

export const recoveryEmailLink = (origin: string, reference: string, code: string) =>
  `${origin}/donations/recover#r=${encodeURIComponent(reference)}.${code}`;

const sameEmail = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Always resolves without telling the caller whether anything matched. */
export async function requestReceiptRecovery(input: { reference: string; email: string; now?: Date }): Promise<void> {
  const now = input.now ?? new Date();
  await withSerializableTransactionRetry(async tx => {
    const donation = await tx.donation.findUnique({
      where: { referenceNumber: input.reference },
      select: { id: true, status: true, donorEmail: true, referenceNumber: true, recoveryRequestedAt: true },
    });
    if (!donation || !ELIGIBLE_STATUSES.has(donation.status) || !sameEmail(donation.donorEmail, input.email)) return;
    if (donation.recoveryRequestedAt && now.getTime() - donation.recoveryRequestedAt.getTime() < RECOVERY_COOLDOWN_MS) return;
    const nonce = randomBytes(18).toString("base64url");
    const expiresAt = new Date(now.getTime() + RECOVERY_TTL_MS);
    await tx.donation.update({ where: { id: donation.id }, data: { recoveryNonce: nonce, recoveryExpiresAt: expiresAt, recoveryRequestedAt: now } });
    await tx.notification.create({
      data: {
        channel: "EMAIL",
        recipient: donation.donorEmail,
        templateKey: "donation-receipt-recovery",
        subject: "Your Amaana Foundation acknowledgement link",
        payload: { referenceNumber: donation.referenceNumber, nonce, expiresAtMs: String(expiresAt.getTime()) },
        donationId: donation.id,
      },
    });
  });
}

/** Returns the new private path once, or null for any invalid, expired or already-used code. */
export async function redeemReceiptRecovery(input: { reference: string; code: string; now?: Date }): Promise<string | null> {
  const now = input.now ?? new Date();
  return withSerializableTransactionRetry(async tx => {
    const donation = await tx.donation.findUnique({
      where: { referenceNumber: input.reference },
      select: { id: true, referenceNumber: true, recoveryNonce: true, recoveryExpiresAt: true },
    });
    if (!donation?.recoveryNonce || !donation.recoveryExpiresAt || donation.recoveryExpiresAt.getTime() <= now.getTime()) return null;
    const expected = Buffer.from(recoveryCode(donation.referenceNumber, donation.recoveryNonce, donation.recoveryExpiresAt.getTime()));
    const supplied = Buffer.from(input.code);
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return null;
    const token = createReceiptToken();
    const claimed = await tx.donation.updateMany({
      where: { id: donation.id, recoveryNonce: donation.recoveryNonce },
      data: { receiptTokenHash: hashReceiptToken(token), recoveryNonce: null, recoveryExpiresAt: null },
    });
    return claimed.count === 1 ? privateDonationAcknowledgementPath(donation.referenceNumber, token) : null;
  });
}
