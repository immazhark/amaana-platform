/**
 * Isolated CSP nonce trial (owner-authorized 1 Dec 2026, preview/test only).
 * Inert unless CSP_NONCE_TRIAL is "report-only" or "enforce"; production never sets it.
 * Produces the same policy as next.config.ts except for script-src.
 */
export type CspTrialMode = "off" | "report-only" | "enforce";

export function parseTrialMode(value: string | undefined): CspTrialMode {
  return value === "report-only" || value === "enforce" ? value : "off";
}

/** Comma list of path prefixes; an entry starting with "!" excludes that path and its children. */
export function pathInTrialScope(pathname: string, scope: string | undefined): boolean {
  const matches = (prefix: string) => prefix === "/" || pathname === prefix || pathname.startsWith(prefix + "/");
  const entries = (scope ?? "/").split(",").map(item => item.trim()).filter(Boolean);
  const excluded = entries.filter(item => item.startsWith("!")).map(item => item.slice(1));
  return !excluded.some(matches) && entries.some(item => !item.startsWith("!") && matches(item));
}

export function buildNoncePolicy(nonce: string, baseline: string, options: { strictDynamic: boolean; dev?: boolean }): string {
  const script = [
    "script-src 'self'", `'nonce-${nonce}'`,
    ...(options.strictDynamic ? ["'strict-dynamic'"] : []),
    ...(options.dev ? ["'unsafe-eval'"] : []),
    "https://checkout.razorpay.com",
  ].join(" ");
  return baseline.split(";").map(part => part.trim()).filter(Boolean)
    .map(part => (/^script-src(\s|$)/.test(part) ? script : part)).join("; ");
}
