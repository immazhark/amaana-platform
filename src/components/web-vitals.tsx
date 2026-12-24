"use client";

import { useReportWebVitals } from "next/web-vitals";
import { createWebVitalDocumentGuard, normalizePublicWebVitalPath } from "@/lib/web-vitals-path";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { sendBestEffortTelemetry } from "@/lib/client-telemetry";

type Metric = Parameters<Parameters<typeof useReportWebVitals>[0]>[0];
type PublicVitalName = "LCP" | "INP" | "CLS";

const SAMPLE_RATE = 0.1;
const ENDPOINT = "/api/analytics/web-vitals";

let sampled: boolean | null = null;
let listenersInstalled = false;
// Bind performance measurements to the initial document route, not a later
// SPA navigation that might enter or leave an assistance/private page.
const initialDocumentPathname: string | null = typeof window === "undefined"
  ? null
  : window.location.pathname;
const pageLoadPath = initialDocumentPathname === null
  ? null
  : normalizePublicWebVitalPath(initialDocumentPathname);
const documentGuard = createWebVitalDocumentGuard(initialDocumentPathname);
const latest = new Map<string, { name: PublicVitalName; value: number }>();
const reportedMetricIds = new Set<string>();

function shouldSample() {
  if (sampled === null) sampled = Math.random() < SAMPLE_RATE;
  return sampled;
}

function sendReport(path: string, name: PublicVitalName, value: number) {
  sendBestEffortTelemetry(ENDPOINT, { path, name, value }, {
    beacon: (endpoint, body) => navigator.sendBeacon(endpoint, body),
    post: fetch,
  });
}

function flushLatest() {
  if (latest.size === 0) return;
  if (!documentGuard.canRecord(window.location.pathname, navigator.webdriver === true)) {
    latest.clear();
    return;
  }
  if (!pageLoadPath) return;
  for (const [id, { name, value }] of latest) {
    // Visibility can alternate repeatedly in a session. Each metric ID
    // contributes at most one bucket; never double-count a resumed tab.
    if (reportedMetricIds.has(id)) continue;
    reportedMetricIds.add(id);
    sendReport(pageLoadPath, name, value);
  }
  latest.clear();
}

function handleWebVital(metric: Metric) {
  if (!shouldSample()) return;
  if (metric.name !== "LCP" && metric.name !== "INP" && metric.name !== "CLS") return;
  if (!Number.isFinite(metric.value) || metric.value < 0) return;

  if (!documentGuard.canRecord(window.location.pathname, navigator.webdriver === true)) return;

  // Next/Web Vitals may report multiple deltas for one id; keep the latest
  // score in memory and send one final sample when the page is backgrounded.
  latest.set(metric.id, { name: metric.name, value: metric.value });
  if (!listenersInstalled) {
    listenersInstalled = true;
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") flushLatest();
    });
    window.addEventListener("pagehide", flushLatest);
  }
}

function WebVitalsReporter() {
  const pathname = usePathname();

  useEffect(() => {
    // This root reporter persists across SPA routes. Never let a return to
    // the original URL re-admit the same document's performance observations.
    if (!documentGuard.observeRoute(pathname)) latest.clear();
  }, [pathname]);

  useReportWebVitals(handleWebVital);
  return null;
}

// Opt-in lives on the server: layout.tsx renders this only when NEXT_PUBLIC_ENABLE_WEB_VITALS is
// "true" at runtime, and the ingest route ignores reports otherwise. A browser-side re-check read an
// un-inlined process.env and was always false, so no real-user metric was ever sent.
export function WebVitals() {
  return <WebVitalsReporter />;
}
