import { describe, expect, it } from "vitest";
import { isAcknowledgementResponse } from "./private-record-response";

const reference = "AFD-2026-SPONSOR1";
const response = (batch: unknown) => ({
  found: true,
  presentation: { tone: "captured", heading: "Donation received", summary: "Recorded.", statusLabel: "Payment verified" },
  donation: {
    referenceNumber: reference, receiptNumber: "ACK-1", donorName: "Synthetic Donor", givingIntent: "SADAQAH", amount: 3000, refundedAmount: 0,
    recordDate: "2026-11-18T10:00:00.000Z", providerPaymentId: "pay_x", appeal: null, fund: { name: "Taleem Fund", slug: "taleem" },
    ...(batch === undefined ? {} : { batch }),
  },
});
const valid = { label: "Reviewed distribution", stage: "CLOSED", stageLabel: "Closed" };

describe("batch response validation", () => {
  it("accepts known batches and legacy responses", () => {
    for (const value of [valid, null, undefined]) expect(isAcknowledgementResponse(response(value), reference)).toBe(true);
  });
  it.each([
    { ...valid, stage: "UNKNOWN" },
    { ...valid, stageLabel: "Payment captured" },
    { ...valid, internalNotes: "private" },
  ])("rejects an invalid batch %j", batch => {
    expect(isAcknowledgementResponse(response(batch), reference)).toBe(false);
  });
});
