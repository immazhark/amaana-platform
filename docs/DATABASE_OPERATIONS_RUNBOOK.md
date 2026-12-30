# Database operations runbook

Covers quota alerts, backup, outage reconciliation, the provider decision and the retirement of unused Railway resources. Recovery evidence from the September rehearsal stays in [DATABASE_RECOVERY_DRILL_2026-09-18.md](DATABASE_RECOVERY_DRILL_2026-09-18.md).

## Measured facts (28 December 2026)

| Fact | Value | Source |
|---|---|---|
| Server | Neon, PostgreSQL 18.7, Singapore, pooled TLS connection | live query |
| Size | under 50 MB | live query |
| Features used | `plpgsql` only: no other extensions, no triggers; 30 migrations, none unfinished | live query |
| Website | Railway Hobby, Singapore, one replica, sleeps when idle | Railway status |
| Plan | Launch (paid, usage billed). Compute 0.25 to 8 CU, 6-hour history. The database does suspend when idle: the monitoring chart shows inactive periods | Neon console, 28 December 2026 |
| Free allowance, for comparison | 100 CU-hours and 5 GB transfer per billing period, 1 GB storage, 6-hour restore window, 1 manual snapshot | [Neon plans](https://neon.com/docs/introduction/plans), [Neon FAQ](https://neon.com/faqs/free-plan-limits-and-quotas) |

**Compute is the cost that matters.** Neon bills while the database is awake. A paid plan does not stop at 100 CU-hours: it bills ([$0.106 per CU-hour on Launch](https://neon.com/docs/introduction/plans)). It suspends after about 5 idle minutes, so steady automated traffic costs more than visitors do. Never idle, the 0.25 CU minimum would be about 182 CU-hours, or $19, a month; a runaway load at the 8 CU ceiling would cost far more, so lower the ceiling. Current usage figures are kept outside this public repository. Longer page caching was assessed and rejected: the website container sleeps many times a day, which empties its cache, and it would risk showing closed appeals or withdrawn photos.

## Quota alerts

`.github/workflows/database-quota.yml` runs every six hours, reads usage from the Neon API (it does not connect to the database) and opens one GitHub issue per metric, threshold (50, 70, 85, 95%) and billing period. The repository is public, so issues contain only a percentage.

It is **off until two repository secrets exist**: `NEON_API_KEY` and `NEON_PROJECT_ID`. Until then each run logs a warning. GitHub also pauses scheduled workflows after 60 days without repository activity.

### When an alert arrives

1. Neon console, project, Usage: compare the percentage with the days left in the period.
2. 50% or 70% early in the period: check request logs for a new crawler and block it at Cloudflare.
3. 85%: decide on a paid plan or the migration below before the period ends.
4. 95% on Free: upgrade now. At 100% Neon suspends the database until the next period: donations, requests and staff sign-in all stop. On a paid plan nothing stops; treat the alert as a cost warning.

**Recommended console settings (owner):** keep scale to zero on, maximum 2 CU, history window 7 days, a daily backup schedule. Do not set a spending limit that suspends services: Neon emails at 80% and 100% of a limit and [can suspend at it](https://neon.com/docs/introduction/plans).

## Backup

- **Present:** Neon's 6-hour restore window, which is the Free default. Paid plans allow up to 7 days and [scheduled backups](https://neon.com/docs/manage/backups); neither carries over by itself. Encryption in transit is on.
- **To confirm in the console:** a current snapshot. The one recorded in the September drill expired on 18 October 2026.
- **Before any migration or service removal:** take a Neon snapshot, plus an encrypted `pg_dump --format=custom` with a PostgreSQL 18 client over the direct (non-pooled) address. Keep it outside the repository. It contains donor and beneficiary data.
- **Restore test:** restore into an empty local PostgreSQL 18, compare row counts, then delete it. A backup that was never restored is not evidence.

## Reconciling money after an outage (read-only)

During an outage no donation can start: the order endpoint needs the database. The risk is a payment that began just before it. The webhook answers 5xx, Razorpay retries for a limited time and may then disable the webhook.

1. Set the window from Neon's operations log, and add 24 hours on each side.
2. Razorpay dashboard: confirm the webhook is **enabled**, and export payments and refunds for the window.
3. Run these inside `BEGIN READ ONLY; ... ROLLBACK;`:

```sql
-- Captured online donations with no capture webhook
SELECT count(*) FROM "Donation" d WHERE d."paymentMethod" = 'RAZORPAY' AND d."capturedAt" IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "PaymentEvent" e WHERE e."donationId" = d.id AND e."eventType" = 'payment.captured');
-- Webhooks that match no donation
SELECT "eventType", count(*) FROM "PaymentEvent" WHERE "donationId" IS NULL GROUP BY 1;
-- Captured without a receipt number
SELECT count(*) FROM "Donation" WHERE status = 'CAPTURED' AND ("receiptNumber" IS NULL OR "capturedAt" IS NULL);
-- Appeal totals that differ from their donations
SELECT a.slug FROM "Appeal" a WHERE a."amountRaised" <> COALESCE((SELECT sum(d.amount - d."refundedAmount")
  FROM "Donation" d WHERE d."appealId" = a.id AND d.status IN ('CAPTURED', 'REFUNDED')), 0);
-- Online orders never completed
SELECT "referenceNumber", "providerOrderId", "createdAt" FROM "Donation"
  WHERE "paymentMethod" = 'RAZORPAY' AND status IN ('CREATED', 'AUTHORIZED') ORDER BY 3 DESC;
```

4. Match every captured Razorpay payment in the export to a `providerPaymentId`. For one that is missing, resend its webhook from the Razorpay dashboard: the application's own capture path then records it once. Never edit donation rows or totals by hand.
5. Compare direct UPI and bank credits with the bank statement (`scripts/direct-credit-review.mjs`).

The database steps were run on 28 December 2026 and showed only known pre-launch test records. Steps 1, 2, 4 and 5 need the owner's dashboards and were not done.

## Zero-cost programme (owner directive, 28 December 2026)

Goal: no recurring hosting or database charge. Nothing in production has changed. Tests ran on GitHub runners with synthetic data only (branch `ops/zero-cost-feasibility-20261228`, `ops/feasibility/`).

### Test results (30 December 2026, CI runs `52635736032`, `52635745836`, head `5da2baf3`)

| Test | Result |
|---|---|
| Database tests on PostgreSQL 17 | 170 of 170 pass |
| Database tests on PostgreSQL 18 | 170 of 170 pass (no 18-specific failures) |
| Encrypted dump and restore, PostgreSQL 18 to 18 and 18 to 17 | All 43 tables, 152 indexes and 135 constraints match; negative checks enforced (non-empty target, wrong passphrase, damaged file all refused) |
| Unchanged production image, 1 CPU and 512 MB (Railway Free size) | 215 requests at concurrency 10, all 200; peak 360 MB, no OOM; ready in 0.96 s; p50 2–244 ms, p95 3–9066 ms |
| Same image, Aiven-style 14 connections + pool 5 | 215 requests at concurrency 10, all 200; peak 360 MB, no OOM; ready in 0.90 s; idle 57 MB; p50 2–24 ms, p95 3–71 ms on warm routes; CPU per page 3–35 ms |
| Same image, 220 ms added latency (Singapore DB, US host) | 215 requests at concurrency 10, all 200; peak 360 MB, no OOM; ready in 2.45 s; idle 57 MB; p50 11–477 ms, p95 43–12199 ms (burst p95 driven by added latency); CPU per page 11–77 ms |
| Same image, 1 CPU and 1 GB | Peak 374 MB, no errors |

### Decision matrix

| Option | Recurring cost | Verdict |
|---|---|---|
| **Google Cloud Run**, website | Compute inside the [free tier](https://cloud.google.com/run/pricing). [Data out beyond 1 GB costs $0.12/GB](https://cloud.google.com/vpc/network-pricing), so cents a month, not a guaranteed zero | **Recommended host.** Runs the current image; not yet tested on Google. Needs a billing account with a card |
| Azure Container Apps, website | The site is awake most of the day, which exceeds the [free grant](https://learn.microsoft.com/en-us/azure/container-apps/billing) | Only with the nonprofit credit |
| Azure nonprofit credit ($2,000 a year) | Zero while granted; [pay-as-you-go after it is used up](https://learn.microsoft.com/en-us/industry/nonprofit/microsoft-for-nonprofits/claim-activate-nonprofit-azure-grant) | Do not depend on it: Microsoft lists [religious or faith-based organisations in India as ineligible](https://www.microsoft.com/en-us/nonprofits/eligibility) |
| Railway Free, website | Zero | Rejected: [512 MB limit and no custom domain for container services](https://docs.railway.com/pricing/plans); production memory has peaked above 512 MB |
| Cloudflare Workers Free, website | Zero | Rejected: [10 ms CPU and 128 MB](https://developers.cloudflare.com/workers/platform/limits/). Pages need more CPU, one password check needs 128 MB alone, and `sharp` does not run there |
| Oracle Always Free, website | Zero | Rejected: [idle servers may be reclaimed](https://docs.oracle.com/en-us/iaas/Content/FreeTier/resourceref.htm), and we would patch the server ourselves |
| **Neon Free**, database | Zero | **Recommended database**, once measured use is safely under 100 CU-hours. Same data and version, no migration. [Stops at the limit](https://neon.com/docs/introduction/plans) |
| Aiven Free, database | Zero | Fallback: no compute-hour cap and backups included, but [20 connections, no region guarantee, no SLA, may power off when idle](https://aiven.io/docs/products/postgresql/concepts/pg-free-tier). A 14-connection + pool-5 simulation passed with no errors and idle 57 MB / peak 360 MB; real Aiven version and region still need an account to confirm |
| Supabase Free, database | Zero | Rejected: [pauses after a quiet week, no backups](https://supabase.com/pricing) |
| **Cloudflare R2**, files | Zero under [10 GB](https://developers.cloudflare.com/r2/pricing/) | Recommended; both buckets together are under 200 MB. S3-compatible, so configuration only, to be proven by a copy test |

### Must be solved before a host change

1. **Client address.** Sign-in and donation rate limits trust `X-Real-IP` because Railway sanitises it (`src/lib/client-address.ts`). Another host does not. A small Cloudflare Worker in front should set the address and a shared secret, and the app must refuse requests without that secret. This is a security change and needs owner approval.
2. **Direct address.** The new host's own address must not expose `/admin` outside Cloudflare Access.
3. **Release step and hourly job.** Migrations (`prisma/railway-predeploy.mjs`) and the notification schedule need new triggers, and `/api/health/version` reads a Railway variable.

### Order of work

1. Neon: block automated traffic, watch a week of measured use, take an encrypted backup, then change to Free. Rollback: change the plan back.
2. Files: copy to R2, compare checksums, then switch configuration. Keep the Railway buckets for 14 days.
3. Website: deploy to Cloud Run on a test address with a synthetic database and Razorpay test keys; run acceptance; then ask separately for the DNS change. Keep Railway running for 14 days. Rollback: restore the DNS record.
4. End the Railway subscription only after all of that.

## Unused Railway resources (#449)

| Resource | Finding | Action |
|---|---|---|
| Service `amaana-rebuild-preview` | Unused; last deployment failed 11 October | Remove. Do not redeploy it: its old release script is not safe to run |
| Bucket `indexed-eclair-hAAR` | 0 objects, 0 bytes, no reference in code or service variables | Remove |
| Bucket `amaana-assistance-staging` | In use despite its name | **Keep** |
| Bucket `amaana-public-media` | In use | Keep |

Retirement, after owner approval: 1) take the backup above; 2) `DATABASE_URL` was removed from the preview service without a deploy on 28 December 2026 (owner approved); its other variables remain, so still do not redeploy it; 3) remove the service and the empty bucket from `.railway/railway.ts` and its parity test in a PR; 4) run `railway config plan` and continue only if it lists exactly those two deletions; 5) apply, then check public version, readiness and one worker run. **Rollback:** revert the PR and apply. The service is rebuilt from commit `974e925f`, but its variables are not restored and must not be copied from production again.
