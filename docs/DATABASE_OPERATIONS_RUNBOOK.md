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

## Provider decision

| Option | For | Against |
|---|---|---|
| **Railway PostgreSQL 18, Singapore** (recommended) | No wake-time limit; same region as the website over a private network; [PostgreSQL 18 template](https://railway.com/deploy/postgresql-18); usage billing ([RAM $10/GB, CPU $20/vCPU, volume $0.15/GB a month](https://docs.railway.com/pricing/plans)), so roughly $2 to $4 a month at this size (estimate) | [Volume backups need the Pro plan](https://docs.railway.com/volumes/backups): on Hobby we must run our own encrypted dump. Singapore volumes and the effect on website sleep need checking first |
| Neon paid plan | No migration, longer restore window | [Neon quotes about $15 a month as typical](https://neon.com/pricing); bots still cost money |
| Neon Free with bots blocked | Free, no migration | Still a hard stop at 100%; bots change |
| Supabase Free | Mumbai and Singapore [regions](https://supabase.com/docs/guides/platform/regions); 500 MB | [Pauses after a quiet week](https://supabase.com/kb/faqs/platform/free-project-pausing); [no automatic backups](https://supabase.com/pricing); PostgreSQL 18 not confirmed, and moving to an older version is unsupported |
| Aiven Free | [Backups included](https://aiven.io/docs/products/postgresql/concepts/pg-free-tier) | [20 connections](https://aiven.io/docs/products/postgresql/reference/pg-connection-limits), no pooling, powers off when idle; its pages disagree on whether a region can be chosen |

**Recommendation:** block the automated traffic now, which buys time at no cost, then move to Railway PostgreSQL once a restore has been rehearsed. Nonprofit credits were not verified.

**Migration outline (needs owner approval):** 1) snapshot and dump; 2) create the database, restore, compare row counts, per-table checksums, sequences and `_prisma_migrations`; 3) run the database tests against a separate empty copy; 4) in a quiet hour stop website and worker writes, take a final dump and restore it (minutes at this size), compare again; 5) change `DATABASE_URL`, deploy, check readiness, sign-in and a donation record; 6) keep Neon untouched for 14 days. **Rollback:** restore the old `DATABASE_URL`. After new writes, rolling back loses them unless they are copied back, so decide within the first hour. Keep this separate from the Prisma 7 upgrade.

## Unused Railway resources (#449)

| Resource | Finding | Action |
|---|---|---|
| Service `amaana-rebuild-preview` | Unused; last deployment failed 11 October | Remove. Do not redeploy it: its old release script is not safe to run |
| Bucket `indexed-eclair-hAAR` | 0 objects, 0 bytes, no reference in code or service variables | Remove |
| Bucket `amaana-assistance-staging` | In use despite its name | **Keep** |
| Bucket `amaana-public-media` | In use | Keep |

Retirement, after owner approval: 1) take the backup above; 2) `DATABASE_URL` was removed from the preview service without a deploy on 28 December 2026 (owner approved); its other variables remain, so still do not redeploy it; 3) remove the service and the empty bucket from `.railway/railway.ts` and its parity test in a PR; 4) run `railway config plan` and continue only if it lists exactly those two deletions; 5) apply, then check public version, readiness and one worker run. **Rollback:** revert the PR and apply. The service is rebuilt from commit `974e925f`, but its variables are not restored and must not be copied from production again.
