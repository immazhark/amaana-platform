# Prisma 6.12.0 to 7.x upgrade plan (audit W0 A01)

Status: PLAN ONLY. No dependency, schema or data change is made by this document. Owner scoped approval is required before any upgrade candidate branch is opened.

## Why
Prisma 6.12.0 is out of vendor support (vendor versioning page, since 19 Nov 2026). `npm audit --omit=dev` shows 0 known advisories on 13 Dec 2026, so the driver is support risk, not an open CVE. Re-run the audit at upgrade time.

## Verified repo facts (13 Dec 2026, main `1dd7bb12`)
- `prisma` and `@prisma/client` are pinned to `6.12.0`. Generator is `prisma-client-js`, datasource `url = env("DATABASE_URL")`, no `binaryTargets`, no `engineType`.
- Package is CommonJS (no `"type"` field). Node 22 in CI and Dockerfile. TypeScript 5.9.2. Both meet the stated v7 minimums (Node 20.19, TS 5.4).
- One shared client: `src/lib/prisma.ts` (`new PrismaClient()`). 86 source files import from `@prisma/client`.
- 13 scripts/seeds/e2e files construct their own `new PrismaClient()` (`scripts/*.mjs`, `prisma/seed*.mjs`, `prisma/import-reviewed-campaigns.mjs`, `e2e/initiative-banners.spec.mjs`). Each needs the adapter.
- Heavy use of `$transaction` (59 files), `$queryRaw` (21), `$executeRaw` (13), `isolationLevel` (18). `$extends` appears only in two database tests.
- 31 migrations. CI runs `prisma generate`, `validate` and `migrate deploy`. The Dockerfile runs `prisma generate` and `prisma validate` in the runtime-dependency stage and copies `prisma/` into the runner.

## Known v7 changes that touch this repo (from the official upgrade guide)
1. Driver adapter is required: add `@prisma/adapter-pg` and pass it to every `new PrismaClient({ adapter })`. Affects `src/lib/prisma.ts` and the 13 files above.
2. Connection settings move to `prisma.config.ts` (datasource URL for CLI commands). Environment loading becomes explicit, so `DATABASE_URL` must be loaded in the config or the runtime.
3. The new `prisma-client` generator needs an explicit `output` path, and `prisma-client-js` is being phased out. Moving the generated client changes the 86 import sites, or needs a re-export shim.
4. ESM: the guide lists ESM-only modules. This CJS package and the `.mjs` scripts must be tested, including the Next.js standalone build.
5. The Rust query engine is replaced. Pooling and timeout defaults move to the `pg` pool, so pool size, idle and connect timeouts must be set explicitly. Railway connection limits need a check.
6. Transactions: re-verify interactive-transaction timeouts, isolation levels and error codes (P2002, P2034, P2025) that the receipt, webhook and legal-hold code depends on.
7. Mapped-enum behaviour is the same as v6 (a planned change was reverted). Confirm with a generate diff.

Open question to resolve in the candidate branch: Prisma 7.10.1 is the newest stable line; 8.0.0-rc.43 is a release candidate. Target 7.x stable. Do not adopt a release candidate for payments.

## Candidate branch procedure (needs owner approval to start)
1. Isolated worktree from verified `main`; new throwaway Postgres (Docker or CI service). No Railway, no production URL, no live data.
2. Bump `prisma`, `@prisma/client`, add `@prisma/adapter-pg`. Add `prisma.config.ts`. Adapt `src/lib/prisma.ts` and the 13 constructors. Set pool options explicitly.
3. Schema delta guard: `prisma migrate diff` from the 31 migrations to `schema.prisma` must be empty before and after. No new migration.
4. Acceptance: clean `npm ci`; `npm run lint`, `typecheck`, `build`; `prisma migrate deploy` on an empty DB; all `*.database.test.ts` (payment, webhook idempotency, receipt, retention, legal hold); Playwright money and assistance journeys; `npm audit --omit=dev` shows no new high or critical.
5. Docker build: runner stage must still contain the generated client and the adapter at runtime.
6. Local limit: this Windows host has no Postgres, so database suites run in CI via `gh workflow run ci.yml --ref <branch>`.

## Rollback
Revert the single candidate PR. Because there is no schema delta and no migration, the database needs no action. Production rollout, if ever approved, stays a separate step: deploy by exact SHA and keep the previous Railway deployment available.

## Not done yet
Reading the exact lockfile against vendor advisory ranges for every runtime dependency, and measuring v7 pool behaviour against Railway limits. Both need the candidate branch.
