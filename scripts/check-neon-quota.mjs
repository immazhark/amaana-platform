import { pathToFileURL } from "node:url";

// Neon Free plan, per project and billing period. Neon suspends the database when either runs out.
const METRICS = [
  { name: "compute", field: "compute_time_seconds", limit: 100 * 3600 },
  { name: "transfer", field: "data_transfer_bytes", limit: 5e9 },
];
const THRESHOLDS = [95, 85, 70, 50];

/** New alerts for this usage. Titles are the deduplication key: metric, threshold and billing period. */
export function quotaAlerts(project, existingTitles) {
  const period = String(project?.consumption_period_start ?? "").match(/^\d{4}-\d{2}-\d{2}(?=T)/)?.[0];
  if (!period) throw new Error("Unexpected usage response: billing period");
  return METRICS.flatMap(({ name, field, limit }) => {
    const used = project[field];
    if (!Number.isFinite(used) || used < 0) throw new Error(`Unexpected usage response: ${name}`);
    const percent = used / limit * 100;
    const level = THRESHOLDS.find(threshold => percent >= threshold);
    if (!level) return [];
    const title = `Database ${name} allowance: ${level}% reached (period from ${period})`;
    if (existingTitles.includes(title)) return [];
    return [{
      title,
      body: `The database has used ${Math.floor(percent)}% of this billing period's ${name} allowance. At 100% the provider suspends it and the website cannot take donations or requests.\n\nWhat to do: docs/DATABASE_OPERATIONS_RUNBOOK.md, "When an alert arrives".`,
    }];
  });
}

async function json(request, url, options) {
  const response = await request(url, { ...options, signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`${new URL(url).hostname} returned HTTP ${response.status}`);
  return response.json();
}

/** Returns the number of alerts raised, or null when the check is not configured. */
export async function runQuotaCheck(env = process.env, request = fetch) {
  if (!env.NEON_API_KEY || !env.NEON_PROJECT_ID) return null;
  const { project } = await json(request, `https://console.neon.tech/api/v2/projects/${encodeURIComponent(env.NEON_PROJECT_ID)}`, {
    headers: { authorization: `Bearer ${env.NEON_API_KEY}`, accept: "application/json" },
  });
  const issues = `https://api.github.com/repos/${env.GITHUB_REPOSITORY}/issues`;
  const headers = { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: "application/vnd.github+json" };
  // shortcut: reads the 100 newest bot issues; page through them if the bot ever opens more than that in a month.
  const existing = await json(request, `${issues}?state=all&creator=${encodeURIComponent("github-actions[bot]")}&per_page=100`, { headers });
  const alerts = quotaAlerts(project, existing.map(issue => issue.title));
  for (const alert of alerts) await json(request, issues, { method: "POST", headers, body: JSON.stringify(alert) });
  return alerts.length;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const raised = await runQuotaCheck();
  console.log(raised === null
    ? "::warning::Database quota alerts are off: NEON_API_KEY or NEON_PROJECT_ID is not set."
    : `Database quota checked; ${raised} new alert(s).`);
}
