import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ permission: vi.fn(), has: vi.fn(), revalidate: vi.fn(), log: vi.fn(), reissue: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("@/lib/auth", () => ({ requirePermission: mocks.permission, hasPermission: mocks.has }));
vi.mock("@/lib/server-log", () => ({ logServerError: mocks.log }));
vi.mock("@/lib/tracking-token-reissue", async () => {
  const actual = await vi.importActual<typeof import("@/lib/tracking-token-reissue")>("@/lib/tracking-token-reissue");
  return { ...actual, reissueTrackingToken: mocks.reissue };
});
import { TrackingTokenError } from "@/lib/tracking-token-reissue";
import { reissueTrackingTokenAction } from "./tracking-actions";

const idle = { kind: "idle", message: "" } as const;
const form = (values: Record<string, string>) => { const data = new FormData(); for (const [key, value] of Object.entries(values)) data.append(key, value); return data; };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.permission.mockResolvedValue({ id: "staff-1" });
  mocks.has.mockReturnValue(true);
});

describe("reissueTrackingTokenAction", () => {
  it("requires assistance.approve first", async () => {
    mocks.permission.mockRejectedValue(new Error("forbidden"));
    await expect(reissueTrackingTokenAction(idle, form({ requestId: "r1", reason: "valid reason" }))).rejects.toThrow("forbidden");
    expect(mocks.permission).toHaveBeenCalledWith("assistance.approve");
    expect(mocks.reissue).not.toHaveBeenCalled();
  });
  it("also requires assistance.update and does nothing without it", async () => {
    mocks.has.mockReturnValue(false);
    const result = await reissueTrackingTokenAction(idle, form({ requestId: "r1", reason: "valid reason" }));
    expect(result.kind).toBe("error");
    expect(mocks.has).toHaveBeenCalledWith({ id: "staff-1" }, "assistance.update");
    expect(mocks.reissue).not.toHaveBeenCalled();
  });
  it("shows the new token once in the result and never logs it", async () => {
    mocks.reissue.mockResolvedValue({ referenceNumber: "AF-2026-123456", token: "NEW-TOKEN-VALUE" });
    const result = await reissueTrackingTokenAction(idle, form({ requestId: "r1", reason: "forwarded by mistake" }));
    expect(result.kind).toBe("success");
    expect(result.message).toContain("AF-2026-123456");
    expect(result.message).toContain("NEW-TOKEN-VALUE");
    expect(mocks.reissue).toHaveBeenCalledWith({ requestId: "r1", actorId: "staff-1", reason: "forwarded by mistake" });
    expect(JSON.stringify(mocks.log.mock.calls)).not.toContain("NEW-TOKEN-VALUE");
    expect(mocks.revalidate).toHaveBeenCalledWith("/admin/requests/r1");
  });
  it("shows staff-safe errors and hides anything unexpected", async () => {
    mocks.reissue.mockRejectedValueOnce(new TrackingTokenError("Request not found."));
    expect(await reissueTrackingTokenAction(idle, form({ requestId: "x", reason: "valid reason" }))).toEqual({ kind: "error", message: "Request not found." });
    mocks.reissue.mockRejectedValueOnce(new Error("db down with secret detail"));
    const hidden = await reissueTrackingTokenAction(idle, form({ requestId: "x", reason: "valid reason" }));
    expect(hidden.kind).toBe("error");
    expect(hidden.message).not.toContain("secret detail");
    expect(JSON.stringify(mocks.log.mock.calls)).not.toContain("secret detail");
  });
  it("rejects a repeated field instead of choosing one", async () => {
    const data = form({ requestId: "r1", reason: "valid reason" }); data.append("requestId", "r2");
    expect((await reissueTrackingTokenAction(idle, data)).kind).toBe("error");
    expect(mocks.reissue).not.toHaveBeenCalled();
  });
});
