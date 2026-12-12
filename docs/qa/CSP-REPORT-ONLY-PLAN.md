# CSP report-only migration plan (audit W1 A06)

Status: DESIGN ONLY, 13 Dec 2026, main `1dd7bb12`. No header, config or production behaviour changes. Production enforcement, and any change to the checkout CSP, needs a separately approved scope.

## Current policy (`next.config.ts:36`)
`default-src 'self'; script-src 'self' 'unsafe-inline' https://checkout.razorpay.com; script-src-attr 'none'; style-src 'self' 'unsafe-inline'; img-src …; font-src 'self' data:; connect-src 'self' https://api.razorpay.com; frame-src https://api.razorpay.com https://checkout.razorpay.com; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`, plus `upgrade-insecure-requests` in production.

Weakness: `script-src 'unsafe-inline'` lets any injected inline script run, so the CSP gives little XSS protection. `style-src 'unsafe-inline'` is a smaller risk and a nonce does not fix it.

## Existing trial (`origin/trial/csp-nonce-20261201`)
Two CSP commits (`f614874a`, `f7d8e68d`), branched from main `7c2f97fa`. The branch is far behind main now. Its diff against current main shows hundreds of unrelated deletions, so do not merge it. Cherry-pick only the CSP files.
- `src/proxy.ts`: when `CSP_NONCE_TRIAL` is `report-only` or `enforce`, it sets a per-request nonce policy for paths in `CSP_NONCE_TRIAL_SCOPE`. Inert by default, and production never sets it.
- `src/lib/csp-nonce-trial.ts`: replaces only `script-src` with `'self' 'nonce-…' 'strict-dynamic' https://checkout.razorpay.com`. It has unit tests, including one that the baseline equals the production header apart from `script-src`.
- The baseline string is a hand-copied duplicate of `next.config.ts`. The test guards drift, but the clean fix is one shared builder for both.

## Gaps in the trial
1. **No report sink.** The policy has no `report-uri` or `report-to`, and the repo has no report endpoint (grep for csp-report, report-uri, report-to, securitypolicyviolation found nothing in `src`). A report-only run would only be visible in a browser console. Needed: a bounded `POST /api/csp-report` route that accepts `application/csp-report` and `application/reports+json`, sets a small size cap, rate-limits, stores no IP or cookies, and logs only directive, blocked host and path. This is a new public endpoint, so it needs scope approval and a rate-limit test.
2. **Nonces force dynamic rendering.** A nonce is per request, so every scoped page must render per request. This loses static or cached HTML and can raise TTFB. The trial's scope list and its guard (no prerendered route in scope) address this. Which routes are currently static was not measured. Measure first.
3. **Payment path.** `strict-dynamic` makes browsers ignore host allow-lists, so the Razorpay script must be loaded by a nonced script. Whether the Razorpay loader is nonced was not tested. Test with the Razorpay **test-mode sandbox** on `/give` and `/donate`, on mobile viewports, with an isolated database.
4. **Inline JSON-LD and Next inline bootstrap scripts** need the nonce. Next 16 reads the nonce from the request's CSP header (the trial sets the request header, which is the documented pattern). Verify in the build.
5. **Styles.** `style-src 'unsafe-inline'` stays. Treat it as a separate, later item.

## Rollout path (each step needs its own approval)
1. Preview or staging only: deploy the trial with `CSP_NONCE_TRIAL=report-only`, scope `/` with static routes excluded. Production unchanged.
2. Add the report endpoint (see gap 1) and collect reports for the money journeys: home, give, donate, assistance, Taleem, receipt recovery, admin login.
3. Compare. Acceptance: zero unexplained violations across the five journeys; Razorpay sandbox payment completes; Playwright and axe unchanged; TTFB and LCP within the existing budgets (lab LCP 1.5 s, TBT 150 ms) on five runs per route, mobile 4G profile.
4. Only then propose production `Content-Security-Policy-Report-Only` for a limited time, then enforcement per route class, starting with non-money pages. The checkout pages go last.

Rollback: unset `CSP_NONCE_TRIAL` and redeploy. The proxy returns to a no-op. For enforcement, keep the old header available as a one-line revert.

## Proposed bounded tasks
- (a) Shared policy builder so `next.config.ts` and the proxy cannot drift. Small, no behaviour change, testable now.
- (b) Report endpoint with tests. Needs approval (new public API).
- (c) Preview measurement run. Needs a preview environment and approval.

## Not checked
Which routes are static today, real TTFB cost, Razorpay loader behaviour under a nonce policy, and Next 16.4.6 nonce handling in this build. I verified no live behaviour.
