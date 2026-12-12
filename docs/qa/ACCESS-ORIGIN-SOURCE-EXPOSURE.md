# Access/origin boundary and source exposure review (audit W0 A04/A05)

Status: LOCAL, READ-ONLY, 13 Dec 2026, main `1dd7bb12`. No request was sent to production or to the Railway origin. No secret value was printed. The scans reported pattern class, file and host only.

## A04. Authorization and Access boundary
Verified locally:
- Every API handler under `src/app/api/admin/**` (4 curated-gallery routes) checks `getCurrentUser()` and `hasPermission()` (for example "Content approval permission is required", 403). The upload route also calls `isSameOrigin`. `/api/jobs/notifications` and `/api/jobs/retention` use `isAuthorizedCronRequest` and return 401 without it. A first grep missed these guards because it looked for other function names, so this finding is from reading the files.
- 22 admin pages and 38 server files use the role and permission helpers. `scripts/audit-admin-edge-coverage.mjs` lists the proposed Cloudflare Access route scope and fails when an admin route is not on the list. Its own header says it is a proposal and not proof that a rule is enforced.
- The application does **not** validate a Cloudflare Access JWT (no `Cf-Access-Jwt-Assertion` or audience check in `src`). Admin security therefore rests on the app session and RBAC alone. Access, if configured, is an extra outer layer.

Not verifiable without live requests (needs owner scope):
1. Whether the Railway origin hostname answers directly, which would bypass Cloudflare and Access.
2. Whether an Access policy exists for `/admin/*` and the admin API paths.
3. Whether `/api/jobs/*` is reachable from the public internet. It is guarded by a secret, but the guard is the only control.

Proposed isolated tests, after owner scope: (a) unit tests with synthetic requests for each admin route (no session, wrong role, right role, cross-origin); (b) one owner-run `curl -I` of the origin hostname with a harmless GET, using the hostname from the Railway dashboard. I will not guess or enumerate hostnames.

Suggested hardening, not applied: validate the Access JWT audience in admin middleware once the owner confirms the Access setup. This is auth work and needs approved scope.

## A05. Source exposure and history
- Repository `immazhark/amaana-platform` is **PUBLIC** (`gh repo view`). It has 6,023 commits and 109 remote branches. I did not change visibility.
- `.gitignore` excludes `.env*` except `.env.example`. The only tracked env-like file is `.env.example`.
- Scan of tracked files at HEAD (AWS, Razorpay, private-key, GitHub, Stripe-live, Slack, Resend, SendGrid and database URLs with passwords): matches are placeholders only (hosts `localhost`, `postgres`, `example.invalid`, `invalid.example`, `blocked.invalid`, `db.example.com`, `host`) in `.env.example`, CI workflows and tests.
- Scan of history on all refs for the same patterns, excluding the lockfile and `graphify-out/`: 13 commits touch a pattern. Every added line that matched was one of the same placeholder database URLs. No vendor token or private key matched.
- Limits: pattern scanning cannot find an arbitrary or custom secret, a secret in a binary, or one in a deleted branch not fetched here. `graphify-out/` is tracked and large (a dirty working-tree file shows it changes locally). It is generated and should not carry secrets, but it is public and bloats history. Consider whether to keep it tracked.
- Public repository risk: source, workflows and docs (including finance holds and internal audit text) are readable by anyone. Whether this is intended is an owner decision. I made no change.

## Handoff to owner
1. Decide whether the repo should stay public. If it should go private, change it in GitHub settings yourself. I will not.
2. If you want a stronger history check, run a full scanner (gitleaks or trufflehog) locally and keep the output private. I did not install anything.
3. If any real secret is ever found: rotate it first, then clean history. I would stop and tell you privately without printing it.

## Not checked
Railway variables, GitHub secrets and settings, branch protection, Cloudflare configuration, the live origin, dependency advisories (A01 covers that), and secrets in issues or PR text.
