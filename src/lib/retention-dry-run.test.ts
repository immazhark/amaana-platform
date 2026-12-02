import { describe, expect, it, vi } from "vitest";
import { PROPOSED_RETENTION, loadRetentionDryRun, retentionCutoff } from "./retention-dry-run";

describe("retentionCutoff", () => {
  it("steps back whole calendar months and clamps to a shorter month", () => {
    expect(retentionCutoff(new Date("2026-12-02T10:00:00Z"), 12).toISOString()).toBe("2025-12-02T10:00:00.000Z");
    expect(retentionCutoff(new Date("2026-12-02T10:00:00Z"), 36).toISOString()).toBe("2023-12-02T10:00:00.000Z");
    expect(retentionCutoff(new Date("2028-02-29T00:00:00Z"), 12).toISOString()).toBe("2027-02-28T00:00:00.000Z");
    expect(retentionCutoff(new Date("2026-03-31T00:00:00Z"), 1).toISOString()).toBe("2026-02-28T00:00:00.000Z");
  });
});

describe("loadRetentionDryRun", () => {
  const now = new Date("2026-12-02T10:00:00Z");
  const make = () => ({
    assistanceRequest: { count: vi.fn().mockResolvedValueOnce(4).mockResolvedValueOnce(2) },
    notification: { count: vi.fn().mockResolvedValue(9) },
  });

  it("counts each proposed class against its own status and cutoff, and only counts", async () => {
    const client = make();
    const rows = await loadRetentionDryRun(client as never, now);
    expect(rows.map(row => [row.key, row.count, row.cutoff])).toEqual([
      ["rejected-requests", 4, "2025-12-02"],
      ["closed-requests", 2, "2023-12-02"],
      ["notifications", 9, "2025-12-02"],
    ]);
    expect(client.assistanceRequest.count.mock.calls[0]![0].where.status).toBe("REJECTED");
    expect(client.assistanceRequest.count.mock.calls[1]![0].where.status).toBe("CLOSED");
    expect(client.notification.count.mock.calls[0]![0].where.status.in).toEqual(["SENT", "FAILED", "CANCELLED"]);
    expect(Object.keys(client).sort()).toEqual(["assistanceRequest", "notification"]);
  });

  it("never counts queued work: pending and processing emails are excluded", async () => {
    const client = make();
    await loadRetentionDryRun(client as never, now);
    expect(client.notification.count.mock.calls[0]![0].where.status.in).not.toContain("PENDING");
    expect(client.notification.count.mock.calls[0]![0].where.status.in).not.toContain("PROCESSING");
  });

  it("keeps the proposed periods aligned with the inventory document", () => {
    expect(PROPOSED_RETENTION.map(rule => rule.months)).toEqual([12, 36, 12]);
  });
});
