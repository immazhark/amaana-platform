# Restore, CI coverage and supply-chain inventory (audit W1 A18/A20)

Status: INVENTORY, 13 Dec 2026, main `1dd7bb12`. Documentation only (corrected 15 Dec: the proposed workflow was removed from this PR).

## Restore and runbooks
- Runbooks present: launch rehearsal, mobile profile, payment/refund operations, personal-data incident, transactional email.
- Database: one recorded drill, `docs/DATABASE_RECOVERY_DRILL_2026-09-18.md`, on the Neon **staging** database. It restored from a snapshot, matched row counts and digests, and restarted the app. It predates the move to Railway Postgres. Whether the production database (Railway) has backups, retention or a tested restore was not found in the repo. Owner action: confirm Railway backup schedule and run one isolated restore drill.
- Media: no restore evidence for the object store (versioning, replication, deletion recovery). Owner action: confirm bucket versioning and test restoring one synthetic object.
- Not proven: RPO and RTO targets. None are recorded.

## CI coverage
- Workflows: `ci.yml` (plan, fast, database, production, browser, verify, production-promotion-readiness), `notification-worker.yml`, `resend-dns-diagnostic.yml`, `retire-merged-task-branch.yml`, `stacked-security.yml`.
- Main is protected by the ruleset "Amaana — Production Main Protection" (active): no deletion, no non-fast-forward, pull request required, required checks `verify` and `Production promotion readiness`. (The classic branch-protection API returns 404 because the ruleset is used.)
- Existing advisory check: `ci.yml` runs `npm run audit:prod` (`npm audit --omit=dev --audit-level=high`) in the fast job (line 86) and the production job (line 234), so high or critical runtime advisories already fail required CI. Gaps: no `npm audit signatures`, no SBOM, no Dependabot config, and dev-dependency advisories are not checked.
- Proposal (not active): a weekly/manual `dependency-review.yml` (signatures, CycloneDX SBOM artifact) is kept at commit `673697d5` for a separate, owner-reviewed workflow PR. Review points before adopting: actions are pinned by tag, not SHA (same as `ci.yml`); the SBOM lists package names and versions only, but artifacts are readable by anyone with repo read access; 30-day retention; about 2-5 runner minutes a week. It adds a schedule, so it needs owner approval.
- Local note: `scripts/test-ci-verification.mjs` fails on this Windows host with and without this change ("Missing CI verification job"). It passes in CI per the repo history, but the cause here is unconfirmed (line endings are suspected).

## Authorization and lockfile
- Route authorization: see `ACCESS-ORIGIN-SOURCE-EXPOSURE.md`. All admin and job routes carry guards.
- Lockfile: v3, committed. `npm audit --omit=dev` reported 0 advisories on 13 Dec. Dev-dependency advisories were not reviewed.
- Prisma 6.12.0 is the one vendor-unsupported runtime dependency (see `PRISMA-7-UPGRADE-PLAN.md`).

## Owner-side dependencies (no edge or cron change made)
A10/A11/A17 and the Railway and Cloudflare settings remain with the owner.
