import { beforeEach, describe, expect, it, vi } from "vitest";
import { DonationPaymentMethod, DonationStatus } from "@prisma/client";

const mocks = vi.hoisted(() => ({
  transaction: vi.fn(),
  donationFind: vi.fn(),
  donationUpdate: vi.fn(),
  appealFind: vi.fn(),
  appealUpdate: vi.fn(),
  appealUpdateMany: vi.fn(),
  notificationCreate: vi.fn(),
  auditCreate: vi.fn(),
}));

vi.mock("@/lib/prisma-transaction", () => ({
  withSerializableTransactionRetry: mocks.transaction,
}));

import { reconcileDirectDonation } from "./direct-donation-reconciliation";

const money = (rupees: number) => ({
  toNumber: () => rupees,
  mul: (scale: number) => ({ toNumber: () => rupees * scale }),
});
const request = { donationId: "donation_test", actorId: "reviewer_test", decision: "VERIFY" as const, notes: "Bank entry matched" };

describe("manual transfer money-state boundary", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.transaction.mockImplementation(async callback => callback({
      donation: { findUnique: mocks.donationFind, updateMany: mocks.donationUpdate },
      appeal: { findUnique: mocks.appealFind, update: mocks.appealUpdate, updateMany: mocks.appealUpdateMany },
      notification: { create: mocks.notificationCreate },
      auditEvent: { create: mocks.auditCreate },
    }));
    mocks.donationFind.mockResolvedValue({
      id: "donation_test", referenceNumber: "AFD-TEST", appealId: "appeal_test",
      donorEmail: "donor@example.test", givingIntent: "GENERAL",
      amount: money(500), status: DonationStatus.PENDING_VERIFICATION,
      paymentMethod: DonationPaymentMethod.DIRECT_UPI,
    });
    mocks.appealFind.mockResolvedValue({
      goalAmount: money(1000), amountRaised: money(100), status: "PUBLISHED",
    });
    mocks.donationUpdate.mockResolvedValue({ count: 1 });
    mocks.appealUpdate.mockResolvedValue({
      id: "appeal_test", goalAmount: money(1000), amountRaised: money(600), status: "PUBLISHED",
    });
  });

  it("rejects unsupported runtime decisions without opening a financial transaction", async () => {
    await expect(reconcileDirectDonation({ ...request, decision: "OTHER" as "VERIFY" }))
      .rejects.toThrow("Invalid reconciliation decision");
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it.each([0, -1, 0.001, Number.MAX_SAFE_INTEGER])(
    "rejects unsafe stored donation amount %s without changing records", async amount => {
      mocks.donationFind.mockResolvedValueOnce({
        id: "donation_test", amount: money(amount), status: DonationStatus.PENDING_VERIFICATION,
        paymentMethod: DonationPaymentMethod.DIRECT_UPI, appealId: "appeal_test",
      });
      await expect(reconcileDirectDonation(request)).rejects.toThrow("Invalid financial amounts");
      expect(mocks.donationUpdate).not.toHaveBeenCalled();
      expect(mocks.appealUpdate).not.toHaveBeenCalled();
      expect(mocks.notificationCreate).not.toHaveBeenCalled();
    },
  );

  it.each([
    [0, 100],
    [-50, 100],
    [1000, -1],
    [Number.MAX_SAFE_INTEGER, 100],
  ])("rejects invalid goal %s or raised amount %s", async (goal, raised) => {
    mocks.appealFind.mockResolvedValueOnce({
      goalAmount: money(goal), amountRaised: money(raised), status: "PUBLISHED",
    });
    await expect(reconcileDirectDonation(request)).rejects.toThrow("Invalid financial amounts");
    expect(mocks.donationUpdate).not.toHaveBeenCalled();
  });

  it("keeps an otherwise valid direct transfer eligible for reconciliation", async () => {
    await expect(reconcileDirectDonation(request)).resolves.toEqual({
      status: DonationStatus.CAPTURED, referenceNumber: "AFD-TEST",
    });
    expect(mocks.donationUpdate).toHaveBeenCalledOnce();
    expect(mocks.appealUpdate).toHaveBeenCalledOnce();
    expect(mocks.notificationCreate).toHaveBeenCalledOnce();
    expect(mocks.auditCreate).toHaveBeenCalledOnce();
  });

  it("verifies a mistakenly rejected transfer through the same capture path", async () => {
    mocks.donationFind.mockResolvedValueOnce({
      id: "donation_test", referenceNumber: "AFD-TEST", appealId: "appeal_test",
      donorEmail: "donor@example.test", givingIntent: "GENERAL",
      amount: money(500), status: DonationStatus.REJECTED,
      paymentMethod: DonationPaymentMethod.BANK_TRANSFER,
    });
    await expect(reconcileDirectDonation(request)).resolves.toEqual({
      status: DonationStatus.CAPTURED, referenceNumber: "AFD-TEST",
    });
    expect(mocks.donationUpdate).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "donation_test", status: DonationStatus.REJECTED },
      data: expect.objectContaining({ status: DonationStatus.CAPTURED }),
    }));
    expect(mocks.appealUpdate).toHaveBeenCalledOnce();
    expect(mocks.notificationCreate).toHaveBeenCalledOnce();
    expect(mocks.auditCreate).toHaveBeenCalledWith({ data: expect.objectContaining({
      action: "donation.transfer.verify",
      metadata: { paymentMethod: DonationPaymentMethod.BANK_TRANSFER, previousStatus: DonationStatus.REJECTED },
    }) });
  });

  it.each([DonationStatus.REJECTED, DonationStatus.CAPTURED])("does not reject a %s transfer", async status => {
    mocks.donationFind.mockResolvedValueOnce({
      id: "donation_test", amount: money(500), status, paymentMethod: DonationPaymentMethod.BANK_TRANSFER, appealId: null,
    });
    await expect(reconcileDirectDonation({ ...request, decision: "REJECT" })).rejects.toThrow("no longer pending verification");
    expect(mocks.donationUpdate).not.toHaveBeenCalled();
  });

  it("does not verify a captured transfer twice", async () => {
    mocks.donationFind.mockResolvedValueOnce({
      id: "donation_test", amount: money(500), status: DonationStatus.CAPTURED, paymentMethod: DonationPaymentMethod.BANK_TRANSFER, appealId: null,
    });
    await expect(reconcileDirectDonation(request)).rejects.toThrow("no longer pending verification");
    expect(mocks.donationUpdate).not.toHaveBeenCalled();
  });
});
