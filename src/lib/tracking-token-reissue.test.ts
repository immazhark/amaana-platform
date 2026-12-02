import { beforeEach, describe, expect, it, vi } from "vitest";

const tx = vi.hoisted(() => ({ assistanceRequest: { findUnique: vi.fn(), update: vi.fn() }, auditEvent: { create: vi.fn() } }));
vi.mock("@/lib/prisma-transaction", () => ({ withSerializableTransactionRetry: (fn: (t: typeof tx) => unknown) => fn(tx) }));
import { hashTrackingToken } from "@/lib/assistance";
import { TRACKING_REISSUE_REASON_MAX, TrackingTokenError, reissueTrackingToken } from "./tracking-token-reissue";

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("ASSISTANCE_TOKEN_PEPPER", "synthetic-assistance-pepper-0123456789");
});

describe("reissueTrackingToken", () => {
  it("replaces the hash, returns the new token once, and audits only who and why", async () => {
    tx.assistanceRequest.findUnique.mockResolvedValue({ id: "r1", referenceNumber: "AF-2026-123456" });
    const result = await reissueTrackingToken({ requestId: "r1", actorId: "staff-1", reason: "Applicant reported the link was forwarded" });
    expect(result.referenceNumber).toBe("AF-2026-123456");
    expect(result.token.length).toBeGreaterThanOrEqual(30);
    const stored = tx.assistanceRequest.update.mock.calls[0]![0].data.trackingTokenHash as string;
    expect(stored).toBe(hashTrackingToken(result.token));
    expect(stored).not.toContain(result.token);
    const audit = JSON.stringify(tx.auditEvent.create.mock.calls[0]![0].data);
    expect(audit).toContain("assistance.tracking_token.reissue");
    expect(audit).not.toContain(result.token);
    expect(audit).not.toContain(stored);
  });
  it("issues a different token each time", async () => {
    tx.assistanceRequest.findUnique.mockResolvedValue({ id: "r1", referenceNumber: "AF-2026-123456" });
    const a = await reissueTrackingToken({ requestId: "r1", actorId: "s", reason: "first" });
    const b = await reissueTrackingToken({ requestId: "r1", actorId: "s", reason: "second" });
    expect(a.token).not.toBe(b.token);
  });
  it.each([
    ["no request", { requestId: "", actorId: "s", reason: "valid reason" }],
    ["no actor", { requestId: "r1", actorId: "", reason: "valid reason" }],
    ["short reason", { requestId: "r1", actorId: "s", reason: "ab" }],
    ["long reason", { requestId: "r1", actorId: "s", reason: "x".repeat(TRACKING_REISSUE_REASON_MAX + 1) }],
  ])("rejects %s before touching the database", async (_name, input) => {
    await expect(reissueTrackingToken(input)).rejects.toThrow(TrackingTokenError);
    expect(tx.assistanceRequest.update).not.toHaveBeenCalled();
  });
  it("reports a missing request without writing", async () => {
    tx.assistanceRequest.findUnique.mockResolvedValue(null);
    await expect(reissueTrackingToken({ requestId: "gone", actorId: "s", reason: "valid reason" })).rejects.toThrow("Request not found.");
    expect(tx.assistanceRequest.update).not.toHaveBeenCalled();
    expect(tx.auditEvent.create).not.toHaveBeenCalled();
  });
});
