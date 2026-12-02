import { requirePermission } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { MIN_VITAL_SAMPLES, PASS_GOOD_SHARE, buildVitalsReport, vitalsWindowStart, type VitalVerdict } from "@/lib/web-vitals-report";

export const dynamic = "force-dynamic";
const WINDOW_DAYS = 28;
// Distinct normalised public paths x 3 metrics stays far below this; the cap only bounds a runaway table.
const MAX_BUCKET_ROWS = 2000;

const VERDICT_LABEL: Record<VitalVerdict, string> = {
  passes: "Passes (75% or more Good)",
  "needs-work": "Needs work",
  insufficient: `Not enough data (fewer than ${MIN_VITAL_SAMPLES} samples)`,
};
const pct = (share: number) => `${(share * 100).toFixed(1)}%`;

export default async function PerformancePage() {
  await requirePermission("rbac.manage");
  const since = vitalsWindowStart(WINDOW_DAYS);
  const rows = await prisma.dailyWebVital.findMany({
    where: { date: { gte: since } },
    select: { path: true, metric: true, excellent: true, good: true, needsImprovement: true, poor: true },
    take: MAX_BUCKET_ROWS,
  });
  const report = buildVitalsReport(rows);

  return <>
    <div className="admin-heading">
      <div>
        <p className="eyebrow">Field performance</p>
        <h1>Real-visitor performance</h1>
        <p className="lead">
          Core Web Vitals reported by visitors&apos; own browsers over the last {WINDOW_DAYS} days. Only counts per page and day are stored, with no visitor,
          session or device identifier. A metric passes when at least {PASS_GOOD_SHARE * 100}% of page loads were Good or better, which is the
          75th-percentile rule. This is field data; it does not replace a lab measurement.
        </p>
      </div>
    </div>
    <section className="card" aria-labelledby="vitals-summary-heading">
      <h2 id="vitals-summary-heading">Summary</h2>
      <div className="admin-table-wrap" tabIndex={0} role="region" aria-label="Core Web Vitals summary">
        <table>
          <thead><tr><th>Metric</th><th>Samples</th><th>Good or better</th><th>Verdict</th></tr></thead>
          <tbody>{report.metrics.map(m => <tr key={m.metric}>
            <td>{m.metric}</td>
            <td>{m.samples}</td>
            <td>{m.samples ? pct(m.goodShare) : "—"}</td>
            <td>{VERDICT_LABEL[m.verdict]}</td>
          </tr>)}</tbody>
        </table>
      </div>
      {report.metrics.every(m => m.samples === 0) && <p className="empty-state">No field data has been collected in this window.</p>}
    </section>
    <section className="card" aria-labelledby="vitals-worst-heading">
      <h2 id="vitals-worst-heading">Pages below the 75% line</h2>
      {report.worstPaths.length === 0
        ? <p className="empty-state">No page with enough samples is below the line.</p>
        : <div className="admin-table-wrap" tabIndex={0} role="region" aria-label="Pages below the Good threshold">
          <table>
            <thead><tr><th>Page</th><th>Metric</th><th>Samples</th><th>Good or better</th></tr></thead>
            <tbody>{report.worstPaths.map(p => <tr key={`${p.metric}${p.path}`}>
              <td>{p.path}</td><td>{p.metric}</td><td>{p.samples}</td><td>{pct(p.goodShare)}</td>
            </tr>)}</tbody>
          </table>
        </div>}
    </section>
  </>;
}
