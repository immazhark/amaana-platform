import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  permission: vi.fn(), revalidate: vi.fn(), log: vi.fn(),
  tx: { dataRightsRequest: { create: vi.fn(), findUnique: vi.fn(), update: vi.fn() }, auditEvent: { create: vi.fn() } },
}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("@/lib/auth", () => ({ requirePermission: mocks.permission }));
vi.mock("@/lib/server-log", () => ({ logServerError: mocks.log }));
vi.mock("@/lib/prisma-transaction", () => ({ withSerializableTransactionRetry: (fn: (tx: typeof mocks.tx) => unknown) => fn(mocks.tx) }));
import { advanceDataRightsRequestAction, createDataRightsRequestAction } from "./data-requests-actions";

const idle = { kind: "idle", message: "" } as const;
const form = (values: Record<string, string>) => { const data = new FormData(); for (const [key, value] of Object.entries(values)) data.append(key, value); return data; };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.permission.mockResolvedValue({ id: "staff-1" });
});

describe("createDataRightsRequestAction", () => {
  it("requires assistance.approve before doing anything", async () => {
    mocks.permission.mockRejectedValue(new Error("forbidden"));
    await expect(createDataRightsRequestAction(idle, form({ kind: "ACCESS" }))).rejects.toThrow("forbidden");
    expect(mocks.permission).toHaveBeenCalledWith("assistance.approve");
    expect(mocks.tx.dataRightsRequest.create).not.toHaveBeenCalled();
  });
  it("logs a case and keeps the note and related reference out of the audit trail", async () => {
    mocks.tx.dataRightsRequest.create.mockResolvedValue({ id: "r1", reference: "DSR-2026-123456" });
    const result = await createDataRightsRequestAction(idle, form({ kind: "ERASURE", relatedReference: "AFD-2026-12345678", note: "Asked by post" }));
    expect(result.kind).toBe("success");
    const data = mocks.tx.dataRightsRequest.create.mock.calls[0]![0].data;
    expect(data).toMatchObject({ kind: "ERASURE", relatedReference: "AFD-2026-12345678", createdById: "staff-1" });
    expect(data.dueAt.getTime()).toBeGreaterThan(data.receivedAt.getTime());
    const audit = JSON.stringify(mocks.tx.auditEvent.create.mock.calls[0]![0].data);
    expect(audit).toContain("data_rights.received");
    expect(audit).not.toContain("AFD-2026-12345678");
    expect(audit).not.toContain("Asked by post");
    expect(mocks.revalidate).toHaveBeenCalledWith("/admin/retention");
  });
  it("rejects personal contact details in the note without saving", async () => {
    const result = await createDataRightsRequestAction(idle, form({ kind: "ACCESS", note: "email me at donor@example.org" }));
    expect(result).toMatchObject({ kind: "error" });
    expect(mocks.tx.dataRightsRequest.create).not.toHaveBeenCalled();
  });
  it("rejects a repeated field instead of picking one", async () => {
    const data = form({ kind: "ACCESS" }); data.append("kind", "ERASURE");
    expect(await createDataRightsRequestAction(idle, data)).toMatchObject({ kind: "error" });
    expect(mocks.tx.dataRightsRequest.create).not.toHaveBeenCalled();
  });
});

describe("advanceDataRightsRequestAction", () => {
  it("moves forward, stamps closure and audits only the status change", async () => {
    mocks.tx.dataRightsRequest.findUnique.mockResolvedValue({ id: "r1", reference: "DSR-2026-123456", status: "IN_PROGRESS" });
    const result = await advanceDataRightsRequestAction(idle, form({ id: "r1", status: "COMPLETED" }));
    expect(result.kind).toBe("success");
    const update = mocks.tx.dataRightsRequest.update.mock.calls[0]![0].data;
    expect(update.status).toBe("COMPLETED");
    expect(update.closedAt).toBeInstanceOf(Date);
    expect(mocks.tx.auditEvent.create.mock.calls[0]![0].data.metadata).toEqual({ from: "IN_PROGRESS", to: "COMPLETED" });
  });
  it("refuses to skip a step or reopen a closed request, re-reading status inside the transaction", async () => {
    mocks.tx.dataRightsRequest.findUnique.mockResolvedValue({ id: "r1", reference: "DSR-2026-123456", status: "RECEIVED" });
    expect(await advanceDataRightsRequestAction(idle, form({ id: "r1", status: "COMPLETED" }))).toMatchObject({ kind: "error" });
    mocks.tx.dataRightsRequest.findUnique.mockResolvedValue({ id: "r1", reference: "DSR-2026-123456", status: "COMPLETED" });
    expect(await advanceDataRightsRequestAction(idle, form({ id: "r1", status: "IN_PROGRESS" }))).toMatchObject({ kind: "error" });
    expect(mocks.tx.dataRightsRequest.update).not.toHaveBeenCalled();
  });
  it("reports a missing request and logs only a fixed event name on unexpected failure", async () => {
    mocks.tx.dataRightsRequest.findUnique.mockResolvedValue(null);
    expect(await advanceDataRightsRequestAction(idle, form({ id: "gone", status: "IDENTITY_CHECKED" }))).toMatchObject({ kind: "error" });
    mocks.tx.dataRightsRequest.findUnique.mockRejectedValue(new Error("db down with secret detail"));
    expect(await advanceDataRightsRequestAction(idle, form({ id: "r1", status: "IDENTITY_CHECKED" }))).toMatchObject({ kind: "error" });
    expect(JSON.stringify(mocks.log.mock.calls)).not.toContain("secret detail");
  });
});

describe("committed data-rights feedback", () => {
  it.each(["create", "advance"] as const)("does not invite a duplicate %s when refresh fails after persistence", async operation => {
    mocks.tx.dataRightsRequest.create.mockResolvedValue({ id: "r1", reference: "DSR-2026-123456" });
    mocks.tx.dataRightsRequest.findUnique.mockResolvedValue({ id: "r1", reference: "DSR-2026-123456", status: "IN_PROGRESS" });
    mocks.revalidate.mockImplementation(() => { throw new Error("private refresh detail"); });
    const result = operation === "create"
      ? await createDataRightsRequestAction(idle, form({ kind: "ACCESS" }))
      : await advanceDataRightsRequestAction(idle, form({ id: "r1", status: "COMPLETED" }));
    expect(result.kind).toBe("success");
    expect(result.message).toContain("DSR-2026-123456");
    expect(result.message).toMatch(/reload the register/i);
    expect(mocks.tx.auditEvent.create).toHaveBeenCalledOnce();
    expect(mocks.revalidate).toHaveBeenCalledOnce();
    expect(mocks.log).toHaveBeenCalledWith("data_rights_refresh_failed", { errorName: "Error" });
    expect(JSON.stringify(mocks.log.mock.calls)).not.toContain("private refresh detail");
  });

  it.each(["create", "advance"] as const)("reports an uncertain %s outcome without claiming no write occurred", async operation => {
    mocks.tx.dataRightsRequest.create.mockResolvedValue({ id: "r1", reference: "DSR-2026-123456" });
    mocks.tx.dataRightsRequest.findUnique.mockResolvedValue({ id: "r1", reference: "DSR-2026-123456", status: "IN_PROGRESS" });
    mocks.tx.auditEvent.create.mockRejectedValue(new Error("private transaction detail"));
    const result = operation === "create"
      ? await createDataRightsRequestAction(idle, form({ kind: "ACCESS" }))
      : await advanceDataRightsRequestAction(idle, form({ id: "r1", status: "COMPLETED" }));
    expect(result.kind).toBe("error");
    expect(result.message).toMatch(/check the register before trying again/i);
    expect(mocks.revalidate).not.toHaveBeenCalled();
    expect(JSON.stringify(mocks.log.mock.calls)).not.toContain("private transaction detail");
  });
});

describe("data-rights multipart input", () => {
  it("rejects a file in the note field before persistence", async () => {
    const data = form({ kind: "ACCESS" });
    data.append("note", new File(["synthetic"], "synthetic.txt"));
    const result = await createDataRightsRequestAction(idle, data);
    expect(result.kind).toBe("error");
    expect(mocks.tx.dataRightsRequest.create).not.toHaveBeenCalled();
    expect(mocks.tx.auditEvent.create).not.toHaveBeenCalled();
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });
});
