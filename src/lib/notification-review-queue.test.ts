import { describe, expect, it } from "vitest";
import { notificationIssueWhere, notificationIssueFilter, notificationQueueOrder } from "./notification-review-queue";
import { NOTIFICATION_OVERDUE_MS } from "./operational-signals";
describe("notification review scope", () => {
  const now = new Date("2026-11-27T00:00:00Z");
  it("preserves the existing health thresholds, email scope and terminal sentinel", () => {
    expect(notificationIssueWhere("stale-processing", now)).toEqual({ channel: "EMAIL", status: "PROCESSING", updatedAt: { lt: new Date("2026-11-26T23:45:00Z") } });
    expect(notificationIssueWhere("overdue", now, null)).toEqual({ channel: "EMAIL", status: { in: ["PENDING", "FAILED"] }, attempts: { lt: 5 }, scheduledFor: { lt: new Date("2026-11-26T22:30:00Z") } });
    expect(notificationIssueWhere("terminal", now)).toEqual({ channel: "EMAIL", status: "FAILED", OR: [{ attempts: { gte: 5 } }, { scheduledFor: { gte: new Date("9999-01-01T00:00:00Z") } }] });
  });
  it("never calls mail held from before the go-live instant overdue, because the worker never sends it", () => {
    const goLive = new Date("2026-11-22T00:52:00Z");
    expect(notificationIssueWhere("overdue", now, goLive)).toMatchObject({ createdAt: { gte: goLive } });
    expect(notificationIssueWhere("terminal", now, goLive)).not.toHaveProperty("createdAt");
  });
  it("allows a full hourly worker cycle before calling mail overdue", () => {
    expect(NOTIFICATION_OVERDUE_MS).toBeGreaterThan(60 * 60 * 1000);
  });
  it("rejects arbitrary and repeated issue selectors without reflecting them", () => {
    for (const value of ["unknown", ["overdue"], null, "private@example.invalid"]) expect(notificationIssueFilter(value, now)).toEqual({ issue: null, invalid: true, where: { id: { in: [] } }, query: { issue: "invalid" } });
    expect(notificationIssueFilter(undefined, now)).toEqual({ issue: null, invalid: false, where: undefined, query: {} });
  });
  it("sorts by the relevant review timestamp with a deterministic tie-breaker", () => {
    expect(notificationQueueOrder("overdue")).toEqual([{ scheduledFor: "asc" }, { id: "asc" }]);
    for (const issue of ["terminal", "stale-processing"] as const) expect(notificationQueueOrder(issue)).toEqual([{ updatedAt: "asc" }, { id: "asc" }]);
    expect(notificationQueueOrder(null)).toEqual([{ status: "asc" }, { createdAt: "desc" }, { id: "desc" }]);
  });
});
