import { CORE_WEB_VITALS, type CoreWebVital } from "@/lib/web-vitals-ingestion";

/** One stored daily bucket row. Counts only: no visitor, session or device identifier exists to report. */
export type VitalBucketRow = {
  path: string;
  metric: string;
  excellent: number;
  good: number;
  needsImprovement: number;
  poor: number;
};

export const MIN_VITAL_SAMPLES = 100;
/** Google's 75th-percentile rule: a metric passes when at least 75% of page loads were Good or better. */
export const PASS_GOOD_SHARE = 0.75;

export type VitalVerdict = "passes" | "needs-work" | "insufficient";
export type MetricSummary = { metric: CoreWebVital; samples: number; goodShare: number; verdict: VitalVerdict };
export type WorstPath = { path: string; metric: CoreWebVital; samples: number; goodShare: number };

const total = (r: VitalBucketRow) => r.excellent + r.good + r.needsImprovement + r.poor;
const goodOf = (r: Pick<VitalBucketRow, "excellent" | "good">) => r.excellent + r.good;
const isCore = (metric: string): metric is CoreWebVital => (CORE_WEB_VITALS as readonly string[]).includes(metric);

export function buildVitalsReport(rows: readonly VitalBucketRow[], options: { worstPathLimit?: number } = {}) {
  const limit = options.worstPathLimit ?? 5;
  const perMetric = new Map<CoreWebVital, { n: number; good: number }>(CORE_WEB_VITALS.map(m => [m, { n: 0, good: 0 }]));
  const perPath = new Map<string, { path: string; metric: CoreWebVital; n: number; good: number }>();

  for (const r of rows) {
    if (!isCore(r.metric)) continue;
    const m = perMetric.get(r.metric)!;
    m.n += total(r);
    m.good += goodOf(r);
    const key = `${r.metric} ${r.path}`;
    const p = perPath.get(key) ?? { path: r.path, metric: r.metric, n: 0, good: 0 };
    p.n += total(r);
    p.good += goodOf(r);
    perPath.set(key, p);
  }

  const metrics: MetricSummary[] = CORE_WEB_VITALS.map(metric => {
    const { n, good } = perMetric.get(metric)!;
    const goodShare = n ? good / n : 0;
    const verdict: VitalVerdict = n < MIN_VITAL_SAMPLES ? "insufficient" : goodShare >= PASS_GOOD_SHARE ? "passes" : "needs-work";
    return { metric, samples: n, goodShare, verdict };
  });

  const worstPaths: WorstPath[] = [...perPath.values()]
    .filter(p => p.n >= MIN_VITAL_SAMPLES / 2 && p.good / p.n < PASS_GOOD_SHARE)
    .map(p => ({ path: p.path, metric: p.metric, samples: p.n, goodShare: p.good / p.n }))
    .sort((a, b) => a.goodShare - b.goodShare || b.samples - a.samples)
    .slice(0, limit);

  return { metrics, worstPaths };
}

/** Start of the reporting window; kept here so server components stay free of impure clock reads. */
export const vitalsWindowStart = (days: number, now = Date.now()) => new Date(now - days * 86_400_000);
