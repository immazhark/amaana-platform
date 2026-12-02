# Canonical factual locks — 2026-09-15

> The broader, current register of figures, identifiers and evidence status is [AMAANA_CANONICAL_FACTS.md](AMAANA_CANONICAL_FACTS.md). This file stays the dated correction layer behind `prisma/canonical-factual-locks.json`.

These values are explicit user-confirmed corrections and supersede older conflicting records. They must remain consistent across public surfaces, admin summaries, seed/migration behavior, impact cards and future reporting.

## Winter Drive 2025–26

Canonical overall metric:

**234 Winter Kits distributed to 234 beneficiaries.**

Supporting phase figures:
- Phase 1: **96 madrasa students**
- Phase 2: **101 Winter Kits**

The phase figures are sub-measures inside the overall drive and must **not** be added to the overall 234 total.

## Compliance status — confirmed 17 September 2026

The earlier master-copy wording that treated 12A / 12AB as awaiting Chartered Accountant confirmation is superseded by Amaana's later confirmation recorded in the launch-readiness register.

Canonical public position:

- **Section 12A / 12AB:** provisional approval is in place; do not describe it as final or permanent.
- **Section 80G:** provisional approval via Form 10AC dated 26 January 2026, covering AY 2026–27 through AY 2028–29; do not describe it as final or permanent.
- **FCRA:** Amaana Foundation is not FCRA-registered.
- **Donation geography:** public fundraising remains domestic-only unless the legal position changes.

This compliance correction is a public-copy lock. Older source text requiring fresh CA confirmation must not overwrite the later confirmed provisional status.

## Emergency neonatal medical-aid case

Canonical amount raised:

**₹107,520**

This supersedes the older ₹107,200 value.

## Implementation source

`prisma/canonical-factual-locks.json` is the structured correction layer applied by `prisma/apply-master-content.mjs`.

The correction layer is deliberately evaluated even when the broader master-content version has already been seeded. This prevents a user-confirmed factual correction from remaining stale merely because the structural content version did not change.

`prisma/master-programmes.json` still contains older source values at this checkpoint and must not be treated as newer authority for these two fields. A later canonical-source consolidation may fold the locks back into that master file, but the structured factual-lock layer is authoritative until that happens.
