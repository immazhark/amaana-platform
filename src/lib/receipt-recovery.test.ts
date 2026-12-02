import { beforeEach, describe, expect, it, vi } from "vitest";

const tx = vi.hoisted(() => ({ donation: { findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() }, notification: { create: vi.fn() } }));
vi.mock("@/lib/prisma-transaction", () => ({ withSerializableTransactionRetry: (fn: (t: typeof tx) => unknown) => fn(tx) }));
import { RECOVERY_COOLDOWN_MS, RECOVERY_TTL_MS, recoveryCode, redeemReceiptRecovery, requestReceiptRecovery } from "./receipt-recovery";
import { renderNotificationEmail } from "./notification-templates";

const now = new Date("2026-12-02T10:00:00Z");
const base = { id: "d1", status: "CAPTURED", donorEmail: "Donor@Example.org", referenceNumber: "AFD-2026-12345678", recoveryRequestedAt: null };
beforeEach(() => { vi.resetAllMocks(); vi.stubEnv("DONATION_TOKEN_PEPPER", "synthetic-pepper"); });

describe("requestReceiptRecovery", () => {
  it("queues one email for a matching donation, storing only a non-secret nonce", async () => {
    tx.donation.findUnique.mockResolvedValue(base);
    await requestReceiptRecovery({ reference: base.referenceNumber, email: "donor@example.org", now });
    const data = tx.notification.create.mock.calls[0]![0].data;
    expect(data).toMatchObject({ recipient: "Donor@Example.org", templateKey: "donation-receipt-recovery", donationId: "d1" });
    const payload = JSON.stringify(data.payload);
    expect(payload).not.toContain(recoveryCode(base.referenceNumber, data.payload.nonce, now.getTime() + RECOVERY_TTL_MS));
    expect(tx.donation.update.mock.calls[0]![0].data.receiptTokenHash).toBeUndefined();
  });
  it.each([
    ["unknown reference", null],
    ["wrong email", { ...base, donorEmail: "other@example.org" }],
    ["failed payment", { ...base, status: "FAILED" }],
    ["inside the cooldown", { ...base, recoveryRequestedAt: new Date(now.getTime() - RECOVERY_COOLDOWN_MS + 1000) }],
  ])("does nothing for %s", async (_name, row) => {
    tx.donation.findUnique.mockResolvedValue(row);
    await expect(requestReceiptRecovery({ reference: base.referenceNumber, email: "donor@example.org", now })).resolves.toBeUndefined();
    expect(tx.notification.create).not.toHaveBeenCalled();
    expect(tx.donation.update).not.toHaveBeenCalled();
  });
});

describe("redeemReceiptRecovery", () => {
  const expiresAt = new Date(now.getTime() + 60_000);
  const row = { id: "d1", referenceNumber: base.referenceNumber, recoveryNonce: "n1", recoveryExpiresAt: expiresAt };
  const code = () => recoveryCode(row.referenceNumber, "n1", expiresAt.getTime());
  it("rotates the link and clears the nonce in one conditional update", async () => {
    tx.donation.findUnique.mockResolvedValue(row);
    tx.donation.updateMany.mockResolvedValue({ count: 1 });
    const path = await redeemReceiptRecovery({ reference: row.referenceNumber, code: code(), now });
    expect(path).toMatch(/^\/donations\/AFD-2026-12345678\/acknowledgement#token=/);
    expect(tx.donation.updateMany.mock.calls[0]![0]).toMatchObject({ where: { id: "d1", recoveryNonce: "n1" }, data: { recoveryNonce: null, recoveryExpiresAt: null } });
  });
  it("refuses a lost race, a wrong code, an expired code and a used code", async () => {
    tx.donation.findUnique.mockResolvedValue(row); tx.donation.updateMany.mockResolvedValue({ count: 0 });
    expect(await redeemReceiptRecovery({ reference: row.referenceNumber, code: code(), now })).toBeNull();
    expect(await redeemReceiptRecovery({ reference: row.referenceNumber, code: "x".repeat(code().length), now })).toBeNull();
    expect(await redeemReceiptRecovery({ reference: row.referenceNumber, code: code(), now: new Date(expiresAt.getTime() + 1) })).toBeNull();
    tx.donation.findUnique.mockResolvedValue({ ...row, recoveryNonce: null });
    expect(await redeemReceiptRecovery({ reference: row.referenceNumber, code: code(), now })).toBeNull();
    expect(tx.donation.updateMany).toHaveBeenCalledTimes(1);
  });
});

describe("recovery email", () => {
  it("builds the link from the server secret at render time", () => {
    const expiresAtMs = now.getTime() + RECOVERY_TTL_MS;
    const mail = renderNotificationEmail("donation-receipt-recovery", { referenceNumber: base.referenceNumber, nonce: "n1", expiresAtMs: String(expiresAtMs) });
    expect(mail.text).toContain(`/donations/recover#r=${base.referenceNumber}.${recoveryCode(base.referenceNumber, "n1", expiresAtMs)}`);
    expect(mail.text).toMatch(/not an 80G tax certificate/);
  });
});
