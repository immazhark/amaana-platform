import { beforeEach, describe, expect, it, vi } from "vitest";

const tx = vi.hoisted(() => ({
  user: { findUnique: vi.fn(), count: vi.fn(), update: vi.fn() },
  session: { deleteMany: vi.fn() },
  auditEvent: { create: vi.fn() },
}));
vi.mock("@/lib/prisma-transaction", () => ({ withSerializableTransactionRetry: (fn: (t: typeof tx) => unknown) => fn(tx) }));
import { StaffAccessError, setStaffAccess } from "./staff-access";

const base = { targetId: "t1", actorId: "a1", to: "SUSPENDED" as const, reason: "Left the team" };
beforeEach(() => { vi.resetAllMocks(); });

describe("setStaffAccess", () => {
  it("suspends, ends sessions and audits who and why only", async () => {
    tx.user.findUnique.mockResolvedValue({ id: "t1", status: "ACTIVE", name: "Staff One" });
    tx.user.count.mockResolvedValue(1);
    expect(await setStaffAccess(base)).toEqual({ name: "Staff One", status: "SUSPENDED" });
    expect(tx.user.update).toHaveBeenCalledWith({ where: { id: "t1" }, data: { status: "SUSPENDED" } });
    expect(tx.session.deleteMany).toHaveBeenCalledWith({ where: { userId: "t1" } });
    const audit = tx.auditEvent.create.mock.calls[0]![0].data;
    expect(audit).toMatchObject({ actorId: "a1", action: "staff.suspend", entityId: "t1", metadata: { reason: "Left the team" } });
  });
  it("reactivates without touching sessions", async () => {
    tx.user.findUnique.mockResolvedValue({ id: "t1", status: "SUSPENDED", name: "Staff One" });
    await setStaffAccess({ ...base, to: "ACTIVE" });
    expect(tx.user.update).toHaveBeenCalledWith({ where: { id: "t1" }, data: { status: "ACTIVE" } });
    expect(tx.session.deleteMany).not.toHaveBeenCalled();
    expect(tx.auditEvent.create.mock.calls[0]![0].data.action).toBe("staff.reactivate");
  });
  it("refuses to suspend the last active administrator", async () => {
    tx.user.findUnique.mockResolvedValue({ id: "t1", status: "ACTIVE", name: "Only Admin" });
    tx.user.count.mockResolvedValue(0);
    await expect(setStaffAccess(base)).rejects.toThrow("last active administrator");
    expect(tx.user.update).not.toHaveBeenCalled();
  });
  it("refuses self-change, bad input and no-op or invited transitions before any write", async () => {
    await expect(setStaffAccess({ ...base, targetId: "a1" })).rejects.toThrow("your own access");
    await expect(setStaffAccess({ ...base, reason: "ab" })).rejects.toThrow(StaffAccessError);
    await expect(setStaffAccess({ ...base, targetId: "" })).rejects.toThrow(StaffAccessError);
    tx.user.findUnique.mockResolvedValue({ id: "t1", status: "SUSPENDED", name: "x" });
    await expect(setStaffAccess(base)).rejects.toThrow("already suspended");
    tx.user.findUnique.mockResolvedValue({ id: "t1", status: "INVITED", name: "x" });
    await expect(setStaffAccess({ ...base, to: "ACTIVE" })).rejects.toThrow("invitation");
    tx.user.findUnique.mockResolvedValue(null);
    await expect(setStaffAccess(base)).rejects.toThrow("Account not found.");
    expect(tx.user.update).not.toHaveBeenCalled();
    expect(tx.auditEvent.create).not.toHaveBeenCalled();
  });
});
