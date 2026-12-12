# Money and assistance journey coverage map (audit W2 A14)

Status: READ-ONLY MAP, 13 Dec 2026, main `1dd7bb12`. Maps the A14 journeys to existing tests. No test was run here: the database suites need Postgres, which this Windows host lacks, so they run only in CI (`database` and `browser` jobs). No gap was fixed; none was found that justified a money-path change without owner scope.

| Journey | Existing coverage (file) |
|---|---|
| Webhook signature rejected before lookup or mutation | `src/app/api/webhooks/razorpay/route.database.test.ts`, `route.test.ts` |
| Duplicate and concurrent webhook events applied once | `route.database.test.ts` (distinct concurrent event IDs, replay), `src/lib/webhook-idempotency.test.ts`, `event-id-fallback.test.ts` |
| Out-of-order events (late failure after capture, refund or newer authorization) | `payment-attempt-order.test.ts`, `payment-failed.test.ts`, `route.database.test.ts` (early refund before capture) |
| Partial and full refunds, fee-covered refunds, concurrent partial refunds | `route.database.test.ts` |
| Rollback and retry when accounting fails | `route.database.test.ts` |
| Order, payment uncertainty and recovery, direct transfer | `e2e/donation-order-recovery.spec.mjs`, `donation-payment-uncertainty.spec.mjs`, `direct-transfer-recovery.spec.mjs` |
| Receipt recovery, expiry and disposal | `donation-acknowledgement-disposal.spec.mjs`, receipt-recovery route tests, `confirmation-rate-limit.database.test.ts` |
| Funds, campaigns, giving streams and ledgers | `fund-campaign.database.test.ts`, `giving-funds.database.test.ts`, `annual-finance-breakdown.database.test.ts`, `fund-giving.spec.mjs` |
| Taleem inventory and reservation | `taleem-journey.database.test.ts` and Taleem component tests |
| Assistance approval, rejection, eligibility, evidence, status | `assistance-approval.database.test.ts`, `assistance-rejection.database.test.ts`, matching `e2e/assistance-*.spec.mjs` |
| Retention, legal hold, data rights | `actions.database.test.ts`, `data-requests-actions.database.test.ts` |

## Limits
- Coverage is by name and keyword. I did not read each assertion or confirm that each test would fail if the behaviour broke (no mutation check).
- Domestic-INR enforcement, appeal-close denial and amount or currency mismatch have test hits (54, 21 and 6 files by keyword), but I did not confirm they assert the exact rule.
- Hyderabad eligibility, capacity and duplicate-request handling for assistance have keyword hits only.
- Real gap candidates to check in CI output or by reading: a money-path mutation check, and a combined end-to-end journey from order to refund to ledger in one test.
