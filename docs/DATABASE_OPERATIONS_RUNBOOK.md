# Database operations runbook

Covers quota alerts, backup, outage reconciliation, the provider decision and the retirement of unused Railway resources. Recovery evidence from the September rehearsal stays in [DATABASE_RECOVERY_DRILL_2026-09-18.md](DATABASE_RECOVERY_DRILL_2026-09-18.md).

## Measured facts (28 December 2026)

| Fact | Value | Source |
|---|---|---|
| Server | Neon, PostgreSQL 18.7, Singapore, pooled TLS connection | live query |
| Size | under 50 MB | live query |
| Features used | `plpgsql` only: no other extensions, no triggers; 30 migrations, none unfinished | live query |
| Website | Railway Hobby, Singapore, one replica, sleeps when idle | Railway status |
| Plan | Launch (paid, usage billed). Compute 0.25 to 2 CU, seven-day history, suspends after five idle minutes | Neon console, reported by the owner, 30 December 2026 |
| Free allowance, for comparison | 100 CU-hours and 5 GB transfer per billing period, 1 GB storage, 6-hour restore window, 1 manual snapshot | [Neon plans](https://neon.com/docs/introduction/plans), [Neon FAQ](https://neon.com/faqs/free-plan-limits-and-quotas) |

**Compute is the cost that matters.** Neon bills while the database is awake. A paid plan does not stop at 100 CU-hours: it bills ([$0.106 per CU-hour on Launch](https://neon.com/docs/introduction/plans)). It suspends after about 5 idle minutes, so steady automated traffic costs more than visitors do. Never idle, the 0.25 CU minimum would be about 182 CU-hours, or $19, a month and the 2 CU ceiling limits a runaway load. Current usage figures are kept outside this public repository. Longer page caching was assessed and rejected: the website container sleeps many times a day, which empties its cache, and it would risk showing closed appeals or withdrawn photos.

## Quota alerts

`.github/workflows/database-quota.yml` runs every six hours, reads usage from the Neon API (it does not connect to the database) and opens one GitHub issue per metric, threshold (50, 70, 85, 95%) and billing period. The repository is public, so issues contain only a percentage.

It is **off until two repository secrets exist**: `NEON_API_KEY` and `NEON_PROJECT_ID`. Neither existed on 30 December 2026. Until then each run logs a warning. Neon's own $5 spending alert is set (reported by the owner): it sends an email and does not cap the bill. GitHub also pauses scheduled workflows after 60 days without repository activity.

### When an alert arrives

1. Neon console, project, Usage: compare the percentage with the days left in the period.
2. 50% or 70% early in the period: check request logs for a new crawler and block it at Cloudflare.
3. 85%: decide on a paid plan or the migration below before the period ends.
4. 95% on Free: upgrade now. At 100% Neon suspends the database until the next period: donations, requests and staff sign-in all stop. On a paid plan nothing stops; treat the alert as a cost warning.

**Console settings, done by the owner:** scale to zero on, maximum 2 CU, seven-day history, daily backup schedule, $5 email alert. Do not set a spending limit that suspends services: Neon [can suspend at it](https://neon.com/docs/introduction/plans).

## Backup

- **Present (reported by the owner, 30 December 2026):** a manual Neon snapshot, a daily backup schedule and seven days of history. A snapshot was restored separately in 1.15 seconds, and all seven tables checked matched (445 records).
- **Limits of that evidence:** seven tables were checked, not all 43. Every copy is inside Neon, so none survives losing the Neon account. The schedule and seven-day history [end on the Free plan](https://neon.com/docs/introduction/plans), which keeps six hours and one manual snapshot.
- **Still missing:** an encrypted copy outside Neon. `ops/feasibility/backup-drill.sh` makes one, restores it and compares every table; it has run on synthetic data only.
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

Goal: no recurring hosting or database charge, and no plan that can bill unexpectedly. Nothing in production has changed. Tests run on GitHub runners with synthetic data only (`.github/workflows/zero-cost-feasibility.yml`, `ops/feasibility/`).

### Test results (30 December 2026)

| Test | Result |
|---|---|
| Database tests on PostgreSQL 17 and 18 | 170 of 170 pass on both |
| Refused deletes | 17 reports `23503` (Prisma `P2003`); 18, which production runs, reports `23001`. Both mean the named foreign key blocked the delete. The tests require one of those codes, the constraint name and unchanged protected rows |
| Encrypted dump and restore, 18 to 18 and 18 to 17 | All 43 tables, 152 indexes and 135 constraints match |
| Production image, 1 CPU and 512 MB | No errors or out-of-memory stops in 215 requests at concurrency 10; peak 359 MB; ready in 0.7 s |
| 0.1 CPU and 512 MB (Render Free size) | No errors, but slowest pages took 47 s in the same burst |
| At most 14 database connections, pool of 5 (Aiven Free size) | Pending: read the `aiven-free-14-connections` job of the feasibility run on commit `225ee995` |
| Database 220 ms away (host in the United States, database in Singapore) | Pending: read the `distant-database-220ms` job of the same run |

### What wakes the database

From 32 hours of Railway request logs, 28 to 29 December. This models awake time; it is not Neon's meter. Figures were reported to the owner directly.

- Nearly every public page reads the database on each request, so every page view restarts the five-minute idle timer.
- **Meta's AI indexer** made about 60% of all requests, fetching the same ten pages some 130 times each.
- **One automated client** (fixed Chrome 124) fetches `/` and `/about` about every 30 minutes, all day.
- The hourly notification and retention job is the next steady cause. It stays.
- Not significant: analytics writes (only sent with a page view, when the database is already awake), health checks (six requests), browser polling (none seen).
- Without that client and every self-identified crawler, modelled awake time roughly halves. Blocking only the first two saves less; that figure is not confirmed. Do not block `facebookexternalhit`: it draws the preview when someone shares an appeal.

### Decision matrix: database

| Option | Card | Can it bill? | Verdict |
|---|---|---|---|
| **Neon Free** | No | No: [stops at 100 CU-hours](https://neon.com/docs/introduction/plans) | **First choice, not yet safe.** Modelled use is above the allowance now. With that client and all self-identified crawlers blocked it fits, with room for about 10 days of round-the-clock campaign traffic; a busy Ramadan month would not fit |
| **Aiven Free** | No | No | **Fallback.** [No hour limit; daily backup, one kept](https://aiven.io/docs/platform/concepts/free-plan). But [20 connections, no pooling, no SLA](https://aiven.io/docs/products/postgresql/concepts/pg-free-tier), Aiven chooses the region and may change it, and may power off an idle service after notice. Set `connection_limit=5`. Version and latency need an account to check |
| Railway Free PostgreSQL | No | No: stops when the $5 runs out | Alternative if the website also moves there: [0.5 GB volume](https://docs.railway.com/pricing/free-plan), beside the website, no hour limit. Shares the website's $5 and needs our own backups. Not tested |
| Supabase Free | No | No | Rejected: [pauses after a quiet week, no backups](https://supabase.com/pricing) |
| Render Free PostgreSQL | No | No | Rejected: [expires after 30 days, no backups](https://render.com/docs/free) |

### Decision matrix: website

| Option | Card | Can it bill? | Verdict |
|---|---|---|---|
| **Railway Free** | No | No: [$5 of usage included each month, then it stops](https://docs.railway.com/pricing/free-plan) | **Leading candidate.** Current usage is about a third of the $5; today's bill is the $5 Hobby subscription. Obstacles below. Replaces the earlier rejection |
| Google Cloud Run | Yes | **Yes** | Rejected as the first choice. Compute, one [scheduled job](https://cloud.google.com/scheduler/pricing) and a 303 MB image fit the free allowances, but [data out costs about $0.12/GB after 1 GB](https://cloud.google.com/vpc/network-pricing): roughly $0.25 to $1.25 a month at recent traffic, more in a campaign, with no hard cap |
| Render Free | No | Only if a card is added | Rejected: [not for production](https://render.com/docs/free), about a minute to wake, 5 GB of traffic, and the slow burst above |
| Netlify Free | Not confirmed | No: [sites pause when credits run out](https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/how-credits-work/) | Rejected: 300 credits, with 15 used per production release and 20 per GB of traffic |
| Vercel Hobby | No | No | Rejected: [non-commercial personal use only](https://vercel.com/docs/limits/fair-use-guidelines) |
| Cloudflare Workers Free | No | No | Rejected for the app: [10 ms CPU, 128 MB](https://developers.cloudflare.com/workers/platform/limits/). Suitable as the small front described below |
| Azure Container Apps, Azure nonprofit credit | Yes | Yes | Rejected: the site exceeds the [free grant](https://learn.microsoft.com/en-us/azure/container-apps/billing), and Microsoft lists [religious organisations in India as ineligible](https://www.microsoft.com/en-us/nonprofits/eligibility) for the credit |
| Oracle Always Free | Yes | Yes | Rejected: [idle servers may be reclaimed](https://docs.oracle.com/en-us/iaas/Content/FreeTier/resourceref.htm), and we would patch the server |

### Must be solved before Railway Free

1. **Memory.** The limit is 512 MB. Hourly readings are normally near 100 MB, but peaked at 749 MB in the last week and 2.5 GB in the last month, with 8 GB allowed. The synthetic burst stayed at 359 MB; large photo uploads were not tested.
2. **Region.** Railway chooses it. If it is not Singapore, pages slow down (measurement pending above), unless the database moves beside the website.
3. **Domain.** Free container services cannot use `amaanafoundation.org`. A free Cloudflare Worker would forward requests (100,000 a day). The app currently redirects its Railway address to the public domain, so this would loop without a change.
4. **Client address.** Sign-in and donation limits trust `X-Real-IP` from Railway (`src/lib/client-address.ts`). The Worker must pass the visitor's address with a shared secret, and the app must refuse requests without it. This is a security change and needs owner approval.
5. **Files.** Free includes one bucket; the app requires separate private and public ones. The second needs another free store, such as [Cloudflare R2](https://developers.cloudflare.com/r2/get-started/) (free under 10 GB, but has a checkout step) or Neon object storage (5 GB on Free).
6. **Hourly job.** Free has no cron. A Worker cron trigger can call the same guarded endpoint.
7. **Running out.** At $5 the website stops until the next cycle. A long campaign could approach that, so usage needs an alert.

### Order of work

1. Owner blocks the two clients in Cloudflare. Watch Neon's own meter for a week.
2. Make the encrypted copy outside Neon and restore it.
3. Neon to Free only if a week's use projects to 70 CU-hours a month or less. Rollback: change the plan back.
4. Test Railway Free in a separate workspace with a synthetic database and Razorpay test keys: region, memory, uploads, wake time.
5. If it passes, build the Worker and the client-address change, run acceptance, then ask separately for the DNS change. Keep the current service for 14 days. Rollback: restore the DNS record.
6. End the Hobby subscription only after all of that.

## Unused Railway resources (#449)

| Resource | Finding | Action |
|---|---|---|
| Service `amaana-rebuild-preview` | Unused; last deployment failed 11 October | Remove. Do not redeploy it: its old release script is not safe to run |
| Bucket `indexed-eclair-hAAR` | 0 objects, 0 bytes, no reference in code or service variables | Remove |
| Bucket `amaana-assistance-staging` | In use despite its name | **Keep** |
| Bucket `amaana-public-media` | In use | Keep |

Retirement, after owner approval: 1) take the backup above; 2) `DATABASE_URL` was removed from the preview service without a deploy on 28 December 2026 (owner approved); its other variables remain, so still do not redeploy it; 3) remove the service and the empty bucket from `.railway/railway.ts` and its parity test in a PR; 4) run `railway config plan` and continue only if it lists exactly those two deletions; 5) apply, then check public version, readiness and one worker run. **Rollback:** revert the PR and apply. The service is rebuilt from commit `974e925f`, but its variables are not restored and must not be copied from production again.
