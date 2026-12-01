/**
 * Fails when a route inside CSP_NONCE_TRIAL_SCOPE is prerendered (static/ISR):
 * its HTML carries no nonce, so enforcing a nonce policy would break hydration.
 * Usage: node scripts/audit-csp-nonce-scope.mjs "<scope>" [buildDir]
 */
import { readFileSync } from "node:fs";
import path from "node:path";
const scope = process.argv[2] ?? "";
const build = path.resolve(process.argv[3] ?? ".next");
const entries = scope.split(",").map(item => item.trim()).filter(Boolean);
const excluded = entries.filter(item => item.startsWith("!")).map(item => item.slice(1));
const inScope = route => {
  const matches = prefix => prefix === "/" || route === prefix || route.startsWith(prefix + "/");
  return !excluded.some(matches) && entries.some(item => !item.startsWith("!") && matches(item));
};
const manifest = JSON.parse(readFileSync(path.join(build, "prerender-manifest.json"), "utf8"));
const offenders = Object.keys(manifest.routes).filter(route => !route.startsWith("/_") && !/\.[a-z]+$/.test(route) && inScope(route));
if (offenders.length) {
  console.error("Prerendered routes inside the nonce scope (make them dynamic or exclude them):\n" + offenders.join("\n"));
  process.exit(1);
}
console.log(`CSP nonce scope clean: ${Object.keys(manifest.routes).length} prerendered routes, none in scope`);
