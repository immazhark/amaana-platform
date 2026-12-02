import { describe, expect, it, vi } from "vitest";
import { FUNNEL_VIEW_PATHS, loadFunnelPageViews } from "./funnel-page-views";

describe("loadFunnelPageViews", () => {
  it("sums only the two donation entry pages and fills a missing page with zero", async () => {
    const groupBy = vi.fn().mockResolvedValue([{ path: "/donate", _sum: { views: 412 } }]);
    const rows = await loadFunnelPageViews({ dailyPageView: { groupBy } } as never, new Date("2026-11-02T10:00:00Z"));
    expect(rows).toEqual([{ path: "/donate", views: 412 }, { path: "/give", views: 0 }]);
    const args = groupBy.mock.calls[0]![0];
    expect(args.where.path.in).toEqual([...FUNNEL_VIEW_PATHS]);
    expect(args.by).toEqual(["path"]);
  });
  it("treats a null sum as zero and never reports a negative count", async () => {
    const groupBy = vi.fn().mockResolvedValue([{ path: "/donate", _sum: { views: null } }, { path: "/give", _sum: { views: -5 } }]);
    expect(await loadFunnelPageViews({ dailyPageView: { groupBy } } as never, new Date())).toEqual([{ path: "/donate", views: 0 }, { path: "/give", views: 0 }]);
  });
});
