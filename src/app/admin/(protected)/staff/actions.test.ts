import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ permission: vi.fn(), revalidate: vi.fn(), log: vi.fn(), set: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("@/lib/auth", () => ({ requirePermission: mocks.permission }));
vi.mock("@/lib/server-log", () => ({ logServerError: mocks.log }));
vi.mock("@/lib/staff-access", async () => ({ ...(await vi.importActual<typeof import("@/lib/staff-access")>("@/lib/staff-access")), setStaffAccess: mocks.set }));
import { StaffAccessError } from "@/lib/staff-access";
import { setStaffAccessAction } from "./actions";

const idle = { kind: "idle", message: "" } as const;
const form = (values: Record<string, string>) => { const data = new FormData(); for (const [k, v] of Object.entries(values)) data.append(k, v); return data; };

beforeEach(() => { vi.resetAllMocks(); mocks.permission.mockResolvedValue({ id: "admin-1" }); });

describe("setStaffAccessAction", () => {
  it("requires rbac.manage before anything else", async () => {
    mocks.permission.mockRejectedValue(new Error("forbidden"));
    await expect(setStaffAccessAction(idle, form({ userId: "u", to: "SUSPENDED", reason: "valid" }))).rejects.toThrow("forbidden");
    expect(mocks.permission).toHaveBeenCalledWith("rbac.manage");
    expect(mocks.set).not.toHaveBeenCalled();
  });
  it("passes the actor from the session, never from the form, and reports the outcome", async () => {
    mocks.set.mockResolvedValue({ name: "Staff One", status: "SUSPENDED" });
    const result = await setStaffAccessAction(idle, form({ userId: "u1", to: "SUSPENDED", reason: "Left", actorId: "attacker" }));
    expect(mocks.set).toHaveBeenCalledWith({ targetId: "u1", actorId: "admin-1", to: "SUSPENDED", reason: "Left" });
    expect(result).toEqual({ kind: "success", message: "Staff One is suspended and signed out." });
    expect(mocks.revalidate).toHaveBeenCalledWith("/admin/staff");
  });
  it("rejects an unknown direction and a repeated field without calling the service", async () => {
    expect((await setStaffAccessAction(idle, form({ userId: "u", to: "DELETE", reason: "valid" }))).kind).toBe("error");
    const data = form({ userId: "u", to: "ACTIVE", reason: "valid" }); data.append("to", "SUSPENDED");
    expect((await setStaffAccessAction(idle, data)).kind).toBe("error");
    expect(mocks.set).not.toHaveBeenCalled();
  });
  it("shows lockout messages and hides unexpected errors", async () => {
    mocks.set.mockRejectedValueOnce(new StaffAccessError("This is the last active administrator. Another administrator must stay active."));
    expect((await setStaffAccessAction(idle, form({ userId: "u", to: "SUSPENDED", reason: "valid" }))).message).toContain("last active administrator");
    mocks.set.mockRejectedValueOnce(new Error("db secret detail"));
    const hidden = await setStaffAccessAction(idle, form({ userId: "u", to: "SUSPENDED", reason: "valid" }));
    expect(hidden.message).not.toContain("secret");
    expect(JSON.stringify(mocks.log.mock.calls)).not.toContain("secret");
  });
});

describe("committed staff-access feedback", () => {
  it.each(["ACTIVE", "SUSPENDED"] as const)("preserves a committed %s outcome when cache refresh fails", async status => {
    mocks.set.mockResolvedValue({ name: "Synthetic Staff", status });
    mocks.revalidate.mockImplementation(() => { throw new Error("private refresh detail"); });
    const result = await setStaffAccessAction(idle, form({ userId: "u1", to: status, reason: "Synthetic reason" }));
    expect(result.kind).toBe("success");
    expect(result.message).toContain(status === "SUSPENDED" ? "suspended and signed out" : "active again");
    expect(result.message).toMatch(/reload the staff register/i);
    expect(mocks.set).toHaveBeenCalledOnce();
    expect(mocks.revalidate).toHaveBeenCalledOnce();
    expect(mocks.log).toHaveBeenCalledWith("staff_access_refresh_failed", { errorName: "Error" });
    expect(JSON.stringify(mocks.log.mock.calls)).not.toContain("private refresh detail");
  });

  it("reports an unconfirmed outcome without asserting that no access change occurred", async () => {
    mocks.set.mockRejectedValue(new Error("private transaction detail"));
    const result = await setStaffAccessAction(idle, form({ userId: "u1", to: "SUSPENDED", reason: "Synthetic reason" }));
    expect(result.kind).toBe("error");
    expect(result.message).toMatch(/check the staff register before trying again/i);
    expect(result.message).not.toMatch(/nothing was changed/i);
    expect(mocks.revalidate).not.toHaveBeenCalled();
    expect(JSON.stringify(mocks.log.mock.calls)).not.toContain("private transaction detail");
  });
});
