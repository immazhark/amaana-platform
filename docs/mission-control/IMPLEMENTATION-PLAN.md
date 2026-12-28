# Amaana Foundation - Implementation Plan (source of truth for what to build next)

Owner-requested on 2 December 2026. This document decides **priority and scope**. The 149-item register (`149-item-status-2026-11-15.csv`) stays the ledger of each row's **classification and evidence**; when the two disagree about *what to do next*, this plan wins, and the register note is updated to match.

**How to use it:** work top to bottom within a tier; do not start a lower tier while a higher tier has an unblocked item. Anything not listed here is not planned. Change a row's tier only with a one-line reason in this file and the matching register note, in the same PR.

**Standing locks (unchanged):** domestic INR only, no FCRA claims; 12A/12AB provisional and 80G unresolved, so no tax-certificate language; verified figures only; donor and beneficiary privacy, synthetic test data only; official cream, blue and gold identity; never push to main; SHA-guarded merges after exact-head CI and the separate promotion check; the former finance holds #684 (merged 21 Nov 2026) and #845 (merged 24 Nov 2026) are closed. Auth, payment, webhook, schema, secret, CSP, cron, recipient messaging and production changes need scoped owner approval; on 2 Dec 2026 the owner approved these generally, and each is still built design-first, additive and switched off until its prerequisites exist.

**Register state (28 Dec 2026):** 75 Completed, 51 Partial, 12 Not started, 3 Implemented, 6 Superseded, 2 Not applicable; 149 rows in total.

> Status 24 Dec 2026: #1338, #1341, #1344, #1346, #1347, #1350, #1351, #1352, #1353, #1354, #1355, #1357, #1358, #1359, #1360 and #1361 merged; production runs `c1e380c9` or later. AF-R076, AF-N22 and AF-MILESTONES closed. Tier A: AF-R048/R049 traced again with no change that beats noise; the next step needs field data (AF-R077). AF-CONSENT's remainder waits on the trustee retention resolution. Full detail: docs/AI_ACTIVE_WORK.md.

## Running issues (not register rows)

| Issue | State | Next step |
|---|---|---|
| Cloudflare analytics beacon blocked by CSP on every page | Open, owner | Turn off Web Analytics auto-injection in the Cloudflare dashboard. Do not loosen the CSP. |
| Mobile speed misses target on a throttled phone (LCP 2.2-3.0 s, blocking time 360-980 ms; run-to-run variance about 2x on the shared host) | Open | Tier A: real-device traces, then one targeted fix. |
| Slow cold image resizes and 503 bursts on gallery pages | Fixed (#1295, #1300) | Re-check live after deploy. |
| Label-in-name accessibility mismatches | Fixed for footer, Eid, contact social, impact tiles (#1293, #1298, #1299) | Intent cards keep a short context label by decision; recorded as accepted. |
| Programme titles too long for search | Fixed (#1294), verified live | None. |
| Applicant could not see reviewer input | Built (#1301): private message on the tracking page, email pointer only | Verify after deploy; migration applies on pre-deploy. |
| Eid 2025 conflict (772 older entry vs 650) and the missing Qurbani 2025 primary source | Recorded, working values in force | Held in docs/AMAANA_CANONICAL_FACTS.md; not re-asked. Replace only if a stronger signed record appears. |

## Order of execution

1. Land the in-flight PRs (#1301, #1302, #1303 and this plan), confirm the Railway runtime, re-run the live accessibility and metadata sweeps.
2. **AF-CONSENT** (data-protection duties): data inventory, purpose and retention map, access and erasure request workflow, incident register. India's Digital Personal Data Protection Act, 2023 applies to the personal data we hold (applicants, donors); confirm exact commencement dates with counsel.
3. **AF-RECEIPTS** (approved 2 Dec 2026, done): expiring self-service receipt recovery on top of the existing acknowledgement PDF and staff reissue.
4. **AF-FUNNEL** (done): outcomes and page-view counts are on /admin/donations.
5. **AF-R048 and AF-R049**: mobile performance, from traces.
6. Tier B items as each owner or external input arrives; Tier C only after A and B; Tier D and E are not scheduled.

## Inputs only the owner can supply

Cloudflare dashboard changes (beacon, Access identities and recovery); durable figures, profile links and identifiers are in docs/AMAANA_CANONICAL_FACTS.md and are not re-asked; the CA's position on 12A/12AB and 80G and the 10BD/10BE workflow (AF-TAX, AF-CSR, AF-FAQ); the trustees' resolution adopting retention periods; optionally the screen-reader check; any wish to revisit recurring mandates or stored reminders, which conflict with the current public promise.

## Tier 0 - Close out: defects fixed or measured, awaiting final verification or one owner input

| ID | Row | Register status | Why and next step |
|---|---|---|---|
| AF-R005 | Public-prefixed media credential names | Partial | Credential-name scanner exists; owner decides whether earlier-build history needs any action. |
| AF-R013 | Admin edge Access/WAF/allow-list requirement | Partial | Cloudflare Access is live in front of /admin (verified 302); the origin-hostname bypass is closed by #1360 (verified 308). Owner: confirm allowed identities and recovery access. |
| AF-R015 | Cloudflare analytics beacon CSP violation | Not started | Beacon is injected at the edge and blocked by CSP on every page. Disable Web Analytics auto-injection in Cloudflare; no CSP loosening. |
| AF-R018 | HSTS preload/subdomain HTTPS review | Partial | HSTS preload header is live. Inventory subdomains, then record. |
| AF-R019 | Governance/muted/gold text contrast outside corrected surfaces; Policy | Completed (closed) | Closed 16 Dec 2026 on live evidence: axe-core 4.14.1, WCAG 2.0/2.1/2.2 A and AA plus best-practice, on 25 public routes at 390 and 1440 and with the mobile menu open: 0 violations. No muted or gold text pair failed AAA either. The remaining AAA-only pairs are #466faa on cream (team designations) and white on #466faa (mobile-menu donate button), both above 5:1. About 3,755 contrast nodes over gradients or images are listed by axe as needs-review; spot-check by hand only if the owner wants it. |
| AF-R043 | Homepage always-dynamic rendering / avoidable TTFB | Completed (closed) | Measured: homepage TTFB about 160 ms. Close; no change. |
| AF-R044 | Footer cumulative layout shift | Completed (closed) | Implemented; collect one real-visitor sample, then close. |
| AF-R046 | Seed/master-content/category import N+1 operations | Completed (closed) | Closed 25 Dec 2026 on the CI database count: media reads and bulk inserts stay at 1 from 2 to 40 initiatives on isolated PostgreSQL (main 87b16d0e); the unbatched control does 40 reads. |
| AF-R053 | Oversized WebP assets/mobile variants | Completed (closed) | Measured: phone hero about 12 KB. Close. |
| AF-R055 | Missing image formats/responsive caching pipeline | Completed (closed) | Implemented; close with header probe evidence. |
| AF-R071 | Missing route skeletons | Completed (closed) | Route skeletons measured unnecessary (all routes 110-345 ms). Close. |
| AF-R077 | Missing real-user Web Vitals attribution | Partial | Report shipped (#1288). Close when 100+ real samples per metric exist.  24 Dec 2026: the browser reporter could never send (client re-check of an un-inlined NEXT_PUBLIC flag, always false); fixed in #1357 with a guard test. Production flag set to true on 24 Dec 2026 with owner approval (deploy cffe63d9). Live check: the production home page queues LCP and CLS reports; the beacon was stubbed in the test page, so nothing was recorded. Automated browsers are excluded by the navigator.webdriver guard. Next: read DailyWebVital after a few days of traffic to settle AF-R048. |
| AF-R081 | Complete truthful build/type/performance release gates | Completed (closed) | Closed 25 Dec 2026: a push to main already runs the full suite (scripts/ci-plan.mjs fullRelease, asserted in scripts/test-ci-plan.mjs; main runs ran every job, docs-only included). |
| AF-R083 | Donate landing page in-page flow and amount presets | Implemented | Implemented; live payment only under separate authorisation. |
| AF-FAQ | Accurate FAQ structured data for real verification questions | Implemented | Implemented; reconcile once 80G wording is settled. |

## Tier A - Do next: high value for Amaana, buildable now

| ID | Row | Register status | Why and next step |
|---|---|---|---|
| AF-CONSENT | Purpose/channel consent, subject requests, retention and incident gove | Partial | DPDP Act 2023 duties without a lawyer: adopt the proposed retention defaults by trustee resolution, then build the counts-only retention report, request register and reviewed deletion job. |
| AF-RECEIPTS | PDF/download and secure recovery for normal donation acknowledgements | Implemented | Self-service recovery is live at /donations/recover (#1327-#1331) with the shared banner (#1343). Acknowledgement only, never a 10BE or 80G certificate. Close after one live recovery by a real donor. |
| AF-FUNNEL | Privacy-safe server-confirmed donation funnel and acquisition reportin | Completed (closed) | Server-confirmed outcomes on /admin/donations (#1107) and anonymous /donate and /give daily visit counts beside them (#1317). Visit-to-gift attribution stays out: it needs a consented event store. Close. |
| AF-GBP | Eligible Google Business Profile with private home/address safeguards | Partial | Profile and stable Maps link are on record (docs/AMAANA_CANONICAL_FACTS.md; sameAs in #1306). Remaining and owner-side: confirm the listing hides any home address. |
| AF-R048 | Current throttled-mobile LCP/TBT/TTI acceptance | Partial | Traced 16 Dec 2026 on the live homepage (390px, 4x CPU, 1.6 Mbps/150 ms, cache off, three runs): FCP = LCP 1.7-2.6 s (LCP is hero text, so it waits on render-blocking CSS: 7 files, about 245 KB decoded); blocking time 200-830 ms. Main thread at 4x: layout about 1.2 s over several passes, script 0.95-1.25 s (about 0.55 s is hydration), style 0.4 s. Not caused by fonts (blocking them changes nothing) and not steady-state CSS cost (forced relayout 8 ms). No single dominant cause; the remaining lever is less render-blocking CSS, which is a larger refactor. Next: one real-device trace before choosing it.  24 Dec 2026 re-trace and live A/B (content-visibility, system font, fetchpriority): none moved LCP beyond noise; home LCP 3.5-5.6 s. Next: 100+ field samples (AF-R077) before any change. |
| AF-R049 | Unproven Companion/motion hydration bottleneck | Partial | 16 Dec trace: hydration runs as one task of about 0.55 s at 4x CPU when the last chunk arrives; the companion panel is already lazy-loaded. Record per-component render time from a real device before touching animation or the companion. |

## Tier B - Valuable, waiting on an owner or external input

| ID | Row | Register status | Why and next step |
|---|---|---|---|
| AF-TAX | Separate reviewed finance export and statutory 10BD/10BE workflow | Not started | Statutory 10BD/10BE workflow. Needs the CA and settled 12A/80G status. Critical but external. |
| AF-FACTS | Conflicting Eid2025 totals and Qurbani2025/2026 year/quantity claims | Partial | Working values 650 (Eid 2025) and 710 (Eid 2026), Qurbani 15 animals and 150+ families (2025), 28 sheep and 350+ families (2026) are recorded with the older 772 entry preserved in docs/AMAANA_CANONICAL_FACTS.md. Not re-asked; replace only if a stronger signed record is found. |
| AF-SETTLEMENT | Provider-bank settlement and direct-transfer exception reconciliation | Partial | Provider-bank and direct-transfer reconciliation. Needs finance and provider data. |
| AF-ALLOCATION | Purpose-restricted disbursement/allocation ledger and maker-checker ap | Partial | Purpose-restricted disbursement ledger with maker-checker. Strong accountability; needs the finance process agreed. |
| AF-R095 | Live transparency/financial breakdown dashboard | Partial | Live financial breakdown. Publish only accountant-reviewed figures. |
| AF-R090 | Qurbani live sponsorship tiers/counter | Not started | Qurbani tiers and live counter for Eid al-Adha. Needs reviewed tier prices and quantities. |
| AF-R088 | Zakat calculator with reviewed rules/data | Partial | Zakat calculator. Rules reviewed internally by the owner before any public enablement. |
| AF-SPONSOR | Anonymous Taleem and aid-unit inventory/reservation sponsorship | Partial | Taleem and aid-unit sponsorship reservations (core programme); test expiry with synthetic inventory. |
| AF-R014 | CSP unsafe-inline script allowance | Partial | Remove unsafe-inline scripts via nonces. Real security gain; needs a staging checkout proof. |
| AF-R017 | CSP report-only rollout and enforced-payment acceptance | Partial | CSP report-only rollout then enforcement; do together with R014. |
| AF-R042 | Real screen-reader/keyboard/200%-zoom acceptance | Partial | Optional human check: someone follows the 8-journey script with a screen reader (about an hour). Not blocking. |
| AF-DARPAN | Current NGO Darpan record/entity/registry link consistency | Partial | Darpan ID TS/2024/0403215 is on record. Check the live Darpan record matches the site, then link it. |
| AF-R074 | Missing verified registry link/entity enrichment | Partial | Verified registry link and entity schema. Depends on AF-DARPAN. |
| AF-R080 | Rich-results and entity-schema live acceptance | Partial | Rich-results acceptance with official validators and Search Console. |
| AF-R082 | Preview noindex/redirect and current search-index acceptance | Partial | Origin-host duplicate removed by #1360 (verified 308). Owner: a quick Search Console coverage check. |
| AF-BING | Bing/IndexNow ownership and publish/update/removal discovery | Partial | Bing Places listing and Store Code are on record. Bing Webmaster Tools verification is UNVERIFIED_NONBLOCKING; IndexNow key file after it is confirmed. |
| AF-EDITORIAL | Source-reviewed local SEO pillars and partner/internal link strategy | Partial | Source-reviewed Hyderabad education and relief pillars for local search. |

## Tier C - Good to have, schedule after Tiers A and B

| ID | Row | Register status | Why and next step |
|---|---|---|---|
| AF-LOCAL | Service-zone assignment, urgency and reviewer SLA metrics | Partial | Service-zone routing and reviewer SLA metrics for the assistance queue. |
| AF-QR | Reviewed offline campaign/masjid QR attribution network | Partial | Masjid and campaign QR attribution. Needs independent Axis/NPCI ownership check. |
| AF-UNIT-COST | Cost-per-kit trend reporting from approved year/unit costs | Partial | Cost-per-kit trend from approved historical numbers. |
| AF-VOLUNTEER | Consented volunteer/partner application and operations | Partial | Stored volunteer intake. The mailto enquiry already meets the public purpose. |
| AF-WHATSAPP | WABA template notifications, signed webhooks and opted-in channels | Not started | WhatsApp receipts and updates. Relevant in India but needs WABA approval and opt-in design. |
| AF-CRM | Optional email stewardship, suppression and reviewed content workflow | Partial | Optional email stewardship with suppression. Conflicts with the no-stored-profile promise unless opt-in. |
| AF-CSR | Reviewed corporate partnership/pledge page and proposal PDF | Partial | Corporate CSR proposal page. Blocked until 12A/80G status is settled. |
| AF-FEEDBACK | Voluntary testimonials/reviews and separate complaint handling | Partial | Voluntary testimonials and a separate complaints path. |
| AF-SOCIAL | Owned social profiles, canonical safe cards and content approval | Partial | Owned social profiles and safe share cards; audit the real profiles. |
| AF-LISTINGS | GuideStar/Candid, IndiaZakat, Give.do, Ketto/Milaap reviewed eligibili | Not started | GuideStar, IndiaZakat, Give.do and similar listings; evidence matrix for the owner. |
| AF-GIVING-PLANNER | Separate Ramadan/Friday/Dhul-Hijjah reminders from provider mandates | Partial | Calendar reminders exist without stored data; scheduled reminders conflict with the public promise. |
| AF-R089 | Hijri/event countdown expansion | Partial | Hijri and event countdown expansion; nice to have. |
| AF-R092 | Seasonal campaign goal/progress features | Partial | Seasonal campaign goals; only after verified goals exist. |
| AF-R079 | Excess remote branches / branch hygiene | Partial | Branch hygiene; needs per-branch owner approval. |
| AF-R085 | Monthly recurring donations | Partial | Recurring mandates. Conflicts with the public no-subscription promise; build only on an explicit trustee decision. |
| AF-NONPROFITS | Google for Nonprofits/Ad Grants eligibility and validator verification | Not started | Optional. Google Ad Grants gives eligible nonprofits free Google Search ads; skip unless you want search advertising. |

## Tier D - Not pursuing: low relevance, over-engineered, or conflicts with Amaana's privacy or public promises

| ID | Row | Register status | Why and next step |
|---|---|---|---|
| AF-R091 | Consent-based Shukr donor wall | Superseded (closed) | Donor wall. Closed by the owner on 2 Dec 2026. |
| AF-DONOR | Donor identity, history, preferences, expiring receipts and data-right | Partial | Donor accounts and history. A small charity does not need them; receipt recovery covers the real need. |
| AF-FAMILY-JAR | Family pooled Sadaqah participation and group report | Not started | Family pooled giving. Complexity without evidence of demand. |
| AF-REFERRAL | Verified partner referrals and scope-limited private attestations | Not started | Partner attestations. Heavy trust and RBAC design for a rare case. |
| AF-ATTESTATION | Private donor verification and aggregate tamper-evident report attesta | Partial | Tamper-evident aggregate reports. Over-engineered for the current scale. |
| AF-BATCH-TRACK | Donor receipt-to-approved distribution batch status reporting | Not started | Donor-visible distribution status risks exposing beneficiary records. |
| AF-DRIVE-SPONSOR | Sponsor approved locality drive with private post-event report | Not started | Locality drive sponsorship. Speculative. |
| AF-PRESS | Approved institutional/press outreach and national expansion evidence | Not started | National press outreach. Outside the Hyderabad scope. |
| AF-R093 | Wasiyyah/legacy-giving page | Partial | Wasiyyah and legacy page. Needs religious and legal review; low demand. |
| AF-R094 | Islamic charity education content pipeline | Partial | Islamic education content pipeline. A content programme, not a website feature. |
| AF-LOCALES | Reviewed Urdu/Telugu critical journeys; optional Hindi; RTL/hreflang p | Superseded (closed) | Urdu and Telugu translation. Closed by the owner on 2 Dec 2026: not of much use. |
| AF-R084 | Expanded donation intentions beyond current supported set | Superseded (closed) | Closed by owner scope on 2 Dec 2026: only Zakat, non-Zakat and normal Sadaqah are offered, and that model already exists and is enforced (per-fund zakatPolicy, allowedIntentsForFund, Zakat refused on appeals not marked eligible). |
| AF-FIDYA | Reviewed Fidya/Kaffarah/Aqiqah/Waqf giving policies and destinations | Superseded (closed) | Closed by owner scope on 2 Dec 2026: Fidya, Kaffarah, Aqiqah and Waqf are not offered. Zakat and non-Zakat only; the owner reviews Zakat eligibility internally. |

## Tier E - Engineering hygiene: opportunistic only, no dedicated programme

| ID | Row | Register status | Why and next step |
|---|---|---|---|
| AF-R057 | Too many stylesheets loaded globally; Route styles are not fully isola | Partial | Global stylesheet pruning: 41-44 KB gzip per route already; risk outweighs gain. |
| AF-R067 | Global CSS <=60KB target not achieved | Partial | The 60 KB target was on raw bytes; gzip budgets are already enforced. Re-baseline. |
| AF-R068 | Unused CSS <10% on key routes unverified | Partial | Unused-CSS target is not measurable without state-aware coverage; low value. |
| AF-R059 | Missing governed cascade layers | Not started | Cascade layers: one family done; continue only when touching those files. |
| AF-R060 | Stacked duplicate donation stylesheet revisions; Appended reconciliati | Partial | Duplicate donation selectors; remove only with visual-parity proof, in a checkout-touching change. |
| AF-R061 | Hard-coded colors outside canonical tokens | Partial | Hard-coded colours: migrate with each file touched. |
| AF-R062 | Excessive important declarations | Partial | !important reduction: opportunistic. |
| AF-R063 | Competing button/card/section/media systems | Partial | Competing component systems: opportunistic. |
| AF-R065 | Missing Prettier formatting and check gate | Partial | Prettier gate: low value. |
| AF-R066 | Incomplete Stylelint design-token/duplicate-selector governance | Partial | Extend Stylelint scope one module at a time as files are touched. |
| AF-R069 | Strict accessibility/import-cycle lint coverage gaps | Partial | Rules still off are recorded with counts; revisit if cheap. |
| AF-R078 | Dated audit documents not archived | Partial | Archiving dated audit documents: low value, risk of broken links. |

## Not listed here

Rows already Completed or Not applicable are done. Superseded rows (AF-R087 trust bar, AF-R091 donor wall, AF-LOCALES translation, AF-R084 and AF-FIDYA by the owner's Zakat and non-Zakat scope, and one earlier row) are closed by owner decision.
