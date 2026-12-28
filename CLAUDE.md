# Amaana Foundation — Claude Code instructions

## Permanent design and engineering directive

At the beginning of every development session, read and follow [docs/directives/MASTER-DESIGN-ENGINEERING-DIRECTIVE.md](docs/directives/MASTER-DESIGN-ENGINEERING-DIRECTIVE.md) in full, alongside the existing startup/coordination requirements. Use [the living traceability matrix](docs/qa/DESIGN-IMPLEMENTATION.md) and [the reconciled execution prompt](docs/directives/MASTER-DESIGN-EXECUTION-PROMPT.md). This owner-authorized permanent programme supplements the existing architecture, factual/privacy locks, single-writer protocol and stricter security/release gates. Material amendments require documented owner authorization; do not silently weaken or remove it.

Repository: `immazhark/amaana-platform`. `AGENTS.md` is the binding working agreement (writer ownership, branch/PR, handoff rules) and is loaded separately; this file adds only operating rules and verified hints. Do not duplicate AGENTS.md here.

## Architecture and non-negotiables
- Next.js, React, strict TypeScript, Tailwind, Prisma/PostgreSQL, Railway. Continue it; do not redesign.
- Domestic-INR contributions only (no FCRA); 12A/12AB provisional, 80G unresolved. The former finance holds #684 and #845 were merged in November 2026; no finance PR is held. The notification worker is live (guarded job endpoint); any change to it needs separate owner approval.
- Donor/beneficiary privacy: identifiable-face redaction and EXIF/GPS removal; synthetic test data only; verified impact figures only; official cream/blue/gold identity and logo.
- Separately scoped owner approval is required before auth/RBAC, payment/webhook, schema/secret, CSP, cron, recipient messaging or production changes.
- Retain CI, separate ready-state promotion checks and SHA-guarded merges. Never push to `main`.
- PR numbers, SHAs and backlog totals in docs are historical; verify against live Git/PR state before using them.

## Where state lives (plain references, not imports)
- Priority and scope of what to build next: `docs/mission-control/IMPLEMENTATION-PLAN.md` (owner-requested source of truth, 2 Dec 2026; tiers A to E over the 149-item register).
- Active writer and current task: `docs/AI_ACTIVE_WORK.md` (canonical). Handoffs: `docs/AI_HANDOFF_LEDGER.md`. Compact startup context: `docs/07_CURRENT_STATE.md`.
- Only one implementation writer. If another agent is `ACTIVE`, do not write to the repo without an explicit owner handoff. If the file and Git/PR state disagree, Git is the truth; fix the file.
- Canonical facts (programme figures, Google/Bing/DARPAN/trust identifiers, tax-status wording and its open items): `docs/AMAANA_CANONICAL_FACTS.md`. Read it before asking the owner for any figure, profile or registration; do not re-ask what it records.
- Read the AGENTS.md takeover list once at a real takeover, not per task.

## Verified commands (run from repo root; CI uses Node 22)
- `npm run lint` (eslint, zero warnings, plus governed stylelint) · `npm run typecheck` · `npm test` (vitest) · `npm run build` · `npm run check` = lint + typecheck + build.
- Static guards run as `node --test scripts/test-*.mjs` (see `.github/workflows/ci.yml` for the exact list); `npm run test:coverage` for coverage.
- Browser acceptance: Playwright specs in `e2e/` (`playwright.config.mjs`). Prisma: `npm run prisma:validate`.
- Source: `src/app` (routes), `src/components`, `src/lib`, `src/content`, `prisma/`, `scripts/` (audits/guards).

## Working rules
- Resume the last verified action. Answer status questions briefly. For a coding task, state the observable outcome and the check, then execute.
- Search the named route, symbol, diff or failing test first; expand through callers as evidence requires. Re-read only after modification, lost detail or when verification demands it.
- Use existing code and test infrastructure; implement through the real entry point; handle retries, partial failure and concurrency.
- Default to one writer and no agent teams. Delegate only a bounded independent question worth the extra context. Native tools are a complete valid choice; add a specialist only for a concrete gap.
- Keep output focused: filter large logs to relevant evidence but keep raw failures reachable.
- After two identical failures, change the hypothesis or name the missing prerequisite.
- Verify affected behaviour and required gates; report implementation, tests, merge, deployment and public verification as separate facts.
- Do not create new dated audit/status files per task; update the canonical records and the existing task PR.
- Keep model/tool config stable within a task. Never enable paid overage, API billing or a model gateway without owner authorisation.
- At compaction or handoff preserve branch/worktree, dirty files, decisions, last check, holds and next action.
