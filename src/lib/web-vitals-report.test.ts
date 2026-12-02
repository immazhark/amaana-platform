import { describe, expect, it } from "vitest";
import { MIN_VITAL_SAMPLES, buildVitalsReport, type VitalBucketRow } from "./web-vitals-report";

const row = (metric: "LCP" | "INP" | "CLS", c: Partial<Omit<VitalBucketRow, "metric">>, path = "/"): VitalBucketRow =>
  ({ path, metric, excellent: 0, good: 0, needsImprovement: 0, poor: 0, ...c });

describe("web vitals report", () => {
  it("passes a metric when at least 75% of samples are good or better (the p75 rule)", () => {
    const r = buildVitalsReport([row("LCP", { excellent: 50, good: 25, needsImprovement: 15, poor: 10 })]);
    const lcp = r.metrics.find(m => m.metric === "LCP")!;
    expect(lcp).toMatchObject({ samples: 100, goodShare: 0.75, verdict: "passes" });
  });

  it("fails just under 75%", () => {
    const lcp = buildVitalsReport([row("LCP", { good: 74, poor: 26 })]).metrics.find(m => m.metric === "LCP")!;
    expect(lcp.verdict).toBe("needs-work");
  });

  it("refuses a verdict below the minimum sample count instead of guessing", () => {
    const lcp = buildVitalsReport([row("INP", { good: MIN_VITAL_SAMPLES - 1 })]).metrics.find(m => m.metric === "INP")!;
    expect(lcp.verdict).toBe("insufficient");
  });

  it("always reports all three core vitals, empty when nothing was collected", () => {
    const r = buildVitalsReport([]);
    expect(r.metrics.map(m => m.metric)).toEqual(["LCP", "INP", "CLS"]);
    expect(r.metrics.every(m => m.verdict === "insufficient" && m.samples === 0)).toBe(true);
  });

  it("sums several days and paths per metric", () => {
    const r = buildVitalsReport([row("CLS", { good: 60 }, "/a"), row("CLS", { good: 60, poor: 5 }, "/b")]);
    expect(r.metrics.find(m => m.metric === "CLS")).toMatchObject({ samples: 125 });
  });

  it("lists only well-sampled paths that fail, worst first, capped", () => {
    const rows = [
      row("LCP", { good: 10, poor: 90 }, "/bad"),
      row("LCP", { good: 40, poor: 60 }, "/meh"),
      row("LCP", { good: 5, poor: 20 }, "/tiny"),
      row("LCP", { good: 100 }, "/fine"),
    ];
    const worst = buildVitalsReport(rows, { worstPathLimit: 2 }).worstPaths;
    expect(worst.map(p => p.path)).toEqual(["/bad", "/meh"]);
    expect(worst[0]).toMatchObject({ metric: "LCP", goodShare: 0.1 });
  });
});
