import { DonationPaymentMethod, DonationStatus, NotificationChannel } from "@prisma/client";
import { shouldMarkAppealFunded } from "@/lib/appeals";
import { createReceiptNumber } from "@/lib/donations";
import { withSerializableTransactionRetry } from "@/lib/prisma-transaction";

const DIRECT_METHODS: DonationPaymentMethod[] = [DonationPaymentMethod.DIRECT_UPI, DonationPaymentMethod.BANK_TRANSFER];

export async function reconcileDirectDonation(input: {
  donationId: string;
  actorId: string;
  decision: "VERIFY" | "REJECT";
  notes: string;
}) {
  const notes = input.notes.trim();
  if (!input.donationId || !input.actorId) throw new Error("Donation and reviewer are required");
  if (!["VERIFY", "REJECT"].includes(input.decision)) throw new Error("Invalid reconciliation decision");
  if (notes.length < 3 || notes.length > 1000) throw new Error("Reconciliation notes must be between 3 and 1000 characters");

  return withSerializableTransactionRetry(async tx => {
    const donation = await tx.donation.findUnique({
      where: { id: input.donationId },
      select: {
        id: true,
        referenceNumber: true,
        appealId: true,
        donorEmail: true,
        givingIntent: true,
        amount: true,
        status: true,
        paymentMethod: true,
      },
    });
    if (!donation) throw new Error("Donation not found");
    if (!DIRECT_METHODS.includes(donation.paymentMethod)) throw new Error("Only direct transfers use manual reconciliation");
    // A mistaken rejection can be corrected by verifying it later; a rejection can only be made while pending.
    const reversingRejection = input.decision === "VERIFY" && donation.status === DonationStatus.REJECTED;
    if (donation.status !== DonationStatus.PENDING_VERIFICATION && !reversingRejection) throw new Error("Donation is no longer pending verification");

    const now = new Date();
    if (input.decision === "REJECT") {
      const changed = await tx.donation.updateMany({
        where: { id: donation.id, status: DonationStatus.PENDING_VERIFICATION },
        data: { status: DonationStatus.REJECTED, reconciliationNotes: notes, reconciledAt: now, reconciledById: input.actorId },
      });
      if (changed.count !== 1) throw new Error("Donation changed during reconciliation");
      await tx.auditEvent.create({ data: { actorId: input.actorId, action: "donation.transfer.reject", entityType: "Donation", entityId: donation.id, metadata: { paymentMethod: donation.paymentMethod } } });
      return { status: DonationStatus.REJECTED, referenceNumber: donation.referenceNumber };
    }

    const appealBefore = donation.appealId
      ? await tx.appeal.findUnique({ where: { id: donation.appealId }, select: { goalAmount: true, amountRaised: true, status: true } })
      : null;
    if (donation.appealId && !appealBefore) throw new Error("Appeal not found");
    const donationPaise = donation.amount.mul(100).toNumber();
    if (appealBefore) {
      const goalPaise = appealBefore.goalAmount.mul(100).toNumber();
      const raisedPaise = appealBefore.amountRaised.mul(100).toNumber();
      if (![donationPaise, goalPaise, raisedPaise].every(Number.isSafeInteger) ||
          donationPaise <= 0 || goalPaise <= 0 || raisedPaise < 0) {
        throw new Error("Invalid financial amounts for transfer reconciliation");
      }
      if (donationPaise > Math.max(0, goalPaise - raisedPaise)) throw new Error("This transfer exceeds the appeal's remaining verified need and requires operator review");
    } else if (!Number.isSafeInteger(donationPaise) || donationPaise <= 0) {
      throw new Error("Invalid financial amounts for transfer reconciliation");
    }

    const changed = await tx.donation.updateMany({
      where: { id: donation.id, status: donation.status },
      data: {
        status: DonationStatus.CAPTURED,
        receiptNumber: createReceiptNumber(donation.referenceNumber),
        capturedAt: now,
        reconciliationNotes: notes,
        reconciledAt: now,
        reconciledById: input.actorId,
      },
    });
    if (changed.count !== 1) throw new Error("Donation changed during reconciliation");

    if (donation.appealId) {
      const appeal = await tx.appeal.update({
        where: { id: donation.appealId },
        data: { amountRaised: { increment: donation.amount } },
        select: { id: true, status: true, goalAmount: true, amountRaised: true },
      });
      if (shouldMarkAppealFunded(appeal.status, appeal.amountRaised, appeal.goalAmount)) {
        await tx.appeal.updateMany({ where: { id: appeal.id, status: "PUBLISHED" }, data: { status: "FUNDED" } });
      }
    }

    await tx.notification.create({
      data: {
        channel: NotificationChannel.EMAIL,
        recipient: donation.donorEmail,
        templateKey: "donation-acknowledgement",
        subject: donation.appealId ? "Thank you for supporting an Amaana Foundation appeal" : "Thank you for your contribution to Amaana Foundation",
        payload: { referenceNumber: donation.referenceNumber, givingIntent: donation.givingIntent },
        donationId: donation.id,
      },
    });
    await tx.auditEvent.create({ data: { actorId: input.actorId, action: "donation.transfer.verify", entityType: "Donation", entityId: donation.id, metadata: { paymentMethod: donation.paymentMethod, previousStatus: donation.status } } });
    return { status: DonationStatus.CAPTURED, referenceNumber: donation.referenceNumber };
  });
}
