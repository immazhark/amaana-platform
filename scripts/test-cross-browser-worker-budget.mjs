import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const config = readFileSync("playwright.cross-browser.config.mjs", "utf8");
const smoke = readFileSync("e2e/cross-browser-smoke.spec.mjs", "utf8");
const workflow = readFileSync(".github/workflows/ci.yml", "utf8");

const chromiumConfig = readFileSync("playwright.config.mjs", "utf8");

test("all Chromium acceptance files retain their assertions with two CI-only workers", () => {
  assert.match(chromiumConfig, /workers:\s*process\.env\.CI\s*\?\s*2\s*:\s*1,/);
  assert.match(chromiumConfig, /fullyParallel:\s*false,/);
  assert.match(chromiumConfig, /retries:\s*process\.env\.CI\s*\?\s*1\s*:\s*0,/);
  assert.match(chromiumConfig, /testDir:\s*['"]\.\/e2e['"]/);
  assert.match(chromiumConfig, /name:\s*['"]chromium['"]/);
  assert.match(workflow, /npx playwright test --config=playwright\.config\.mjs/);
});

test("CI runs Firefox and WebKit together without omitting either project or retries", () => {
  assert.match(config, /workers:\s*process\.env\.CI\s*\?\s*2\s*:\s*1,/);
  assert.match(config, /fullyParallel:\s*false,/);
  assert.match(config, /testMatch:\s*\/cross-browser-smoke\\\.spec\\\.mjs\//);
  assert.match(config, /retries:\s*process\.env\.CI\s*\?\s*1\s*:\s*0,/);
  for (const browser of ["firefox", "webkit"]) {
    assert.match(config, new RegExp("name:\\s*['\\\"]" + browser + "['\\\"]"));
  }
});

test("full-route cross-browser assertions and the 35-minute job budget remain unchanged", () => {
  for (const route of ["/", "/our-work", "/impact", "/donate", "/request-assistance", "/privacy"]) {
    assert.ok(smoke.includes("'"+route+"'"), "Route " + route + " must remain covered");
  }
  assert.match(smoke, /for \(const width of \[375, 1440\]\)/);
  assert.match(smoke, /getByRole\('link', \{ name: 'Skip to content' \}\)/);
  assert.match(workflow, /timeout-minutes: \$\{\{ needs\.plan\.outputs\.mode == 'full' && 35 \|\| 20 \}\}/);
  assert.match(workflow, /npx playwright test --config=playwright\.cross-browser\.config\.mjs/);
});

// One 35-minute runner took 28-32 minutes and then timed out on main (run 51690702166), so full acceptance is split.
test("full browser acceptance is split across runners without dropping or masking a shard", () => {
  const job = workflow.match(/^  browser:\r?\n([\s\S]*?)(?=^  verify:)/m)?.[1] ?? "";
  assert.match(job, /shard: \$\{\{ fromJSON\(needs\.plan\.outputs\.mode == 'full' && '\[1,2,3\]' \|\| '\[1\]'\) \}\}/);
  assert.match(job, /fail-fast: false/);
  assert.match(job, /SHARD: \$\{\{ matrix\.shard \}\}\/\$\{\{ strategy\.job-total \}\}/);
  assert.equal(job.match(/npx playwright test --config=playwright\.config\.mjs --shard="\$SHARD"/g)?.length, 2);
  assert.match(job, /if: needs\.plan\.outputs\.crossBrowser == 'true' && matrix\.shard == 1/);
  assert.equal(job.match(/^ {10}name: .*\$\{\{ github\.sha \}\}-\$\{\{ matrix\.shard \}\}\r?$/gm)?.length, 3);
  assert.doesNotMatch(job, /continue-on-error/);
});
