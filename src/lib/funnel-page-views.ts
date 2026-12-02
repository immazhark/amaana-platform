import type { Prisma } from "@prisma/client";
import { analyticsDateForHyderabad } from "@/lib/public-analytics";

/** Anonymous per-day page counts for the two donation entry pages, summed over the funnel window. Counts visits to a page,
 * not people, and nothing here is linked to any donation or donor. */
export const FUNNEL_VIEW_PATHS = ["/donate", "/give"] as const;
export type FunnelPageViews = { path: string; views: number }[];

export async function loadFunnelPageViews(client: Pick<Prisma.TransactionClient, "dailyPageView">, windowStart: Date): Promise<FunnelPageViews> {
  const groups = await client.dailyPageView.groupBy({
    by: ["path"],
    where: { path: { in: [...FUNNEL_VIEW_PATHS] }, date: { gte: analyticsDateForHyderabad(windowStart) } },
    _sum: { views: true },
  });
  const byPath = new Map(groups.map(group => [group.path, group._sum.views ?? 0]));
  return FUNNEL_VIEW_PATHS.map(path => ({ path, views: Math.max(0, byPath.get(path) ?? 0) }));
}
