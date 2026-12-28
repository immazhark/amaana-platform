import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { quotaAlerts, runQuotaCheck } from "./check-neon-quota.mjs";

const period = "2026-12-01T00:00:00Z";
const usage = (computePct, transferPct = 0) => ({
  compute_time_seconds: computePct / 100 * 100 * 3600,
  data_transfer_bytes: transferPct / 100 * 5e9,
  consumption_period_start: period,
});
const titles = alerts => alerts.map(alert => alert.title);

test("each threshold alerts at its boundary and only the highest crossed one is raised", () => {
  for (const [used, level] of [[49.9, null], [50, 50], [69.9, 50], [70, 70], [85, 85], [95, 95], [130, 95]]) {
    assert.deepEqual(titles(quotaAlerts(usage(used), [])), level ? [`Database compute allowance: ${level}% reached (period from 2026-12-01)`] : [], String(used));
  }
});

test("the alert says whether the plan stops the database or bills for it, and never guesses", () => {
  const body = type => quotaAlerts({ ...usage(96), owner: { subscription_type: type } }, [])[0].body;
  assert.match(body("free_v3"), /suspends/);
  for (const type of ["launch_v3", "scale_v3"]) {
    assert.match(body(type), /billed/);
    assert.doesNotMatch(body(type), /suspends/);
  }
  assert.match(quotaAlerts(usage(96), [])[0].body, /plan is unknown/i);
});

test("an alert is raised once per threshold, metric and billing period", () => {
  const [first] = quotaAlerts(usage(72), []);
  assert.deepEqual(quotaAlerts(usage(80), [first.title]), []);
  assert.equal(quotaAlerts(usage(86), [first.title]).length, 1);
  assert.equal(quotaAlerts({ ...usage(72), consumption_period_start: "2027-01-01T00:00:00Z" }, [first.title]).length, 1);
  assert.deepEqual(titles(quotaAlerts(usage(72, 51), [first.title])), ["Database transfer allowance: 50% reached (period from 2026-12-01)"]);
});

test("missing or malformed usage fails instead of reading as zero", () => {
  for (const bad of [{}, { ...usage(1), compute_time_seconds: undefined }, { ...usage(1), data_transfer_bytes: -1 }, { ...usage(1), consumption_period_start: "x" }]) {
    assert.throws(() => quotaAlerts(bad, []), /usage response/);
  }
});

const env = { NEON_API_KEY: "synthetic-key", NEON_PROJECT_ID: "synthetic-project", GITHUB_TOKEN: "synthetic-token", GITHUB_REPOSITORY: "owner/repo" };
const reply = (body, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => body });

test("the run reads usage, skips existing alerts and never publishes identifiers", async () => {
  const calls = [];
  const request = async (url, options = {}) => {
    calls.push({ url, options });
    if (url.startsWith("https://console.neon.tech/")) return reply({ project: usage(88) });
    return reply(options.method === "POST" ? {} : []);
  };
  assert.equal(await runQuotaCheck(env, request), 1);
  const posted = calls.find(call => call.options.method === "POST");
  assert.match(JSON.parse(posted.options.body).title, /85% reached/);
  assert.doesNotMatch(posted.options.body, /synthetic-/);
  assert.equal(calls.filter(call => call.url.includes("neon.tech")).every(call => !call.options.method), true);
});

test("a failed usage or issue request fails the run, and an unconfigured run does nothing", async () => {
  await assert.rejects(runQuotaCheck(env, async () => reply({}, false)), /HTTP 500/);
  await assert.rejects(runQuotaCheck(env, async url => reply({ project: usage(88) }, url.includes("neon.tech"))), /HTTP 500/);
  assert.equal(await runQuotaCheck({}, () => assert.fail("unexpected request")), null);
});

test("the workflow has only the permission it needs and runs this check on a schedule", () => {
  const workflow = readFileSync(new URL("../.github/workflows/database-quota.yml", import.meta.url), "utf8");
  assert.match(workflow, /permissions:\r?\n {2}contents: read\r?\n {2}issues: write\r?\n/);
  assert.match(workflow, /cron: "17 \*\/6 \* \* \*"/);
  assert.match(workflow, /node scripts\/check-neon-quota\.mjs/);
  assert.doesNotMatch(workflow, /DATABASE_URL|pull_request/);
});
