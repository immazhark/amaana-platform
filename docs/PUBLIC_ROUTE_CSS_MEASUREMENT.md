## Next16 JavaScript assignment follow-up — AF-R047

The fallback now emits independent `jsRouteAttributionAvailable`, `jsMetric` and `jsRoutes` fields when every page has `entryJSFiles` and the shared build manifest is available. The reporter unions all JavaScript segments in each page manifest (including error boundaries and metadata) with `build-manifest.json.rootMainFiles`, matching the installed Next16 bundle-stat resource selection. It deduplicates files and counts actual uncompressed file sizes. This differs deliberately from CSS entry selection; do not interpret the union as the exact initial network requests.

No generated JavaScript is executed. Unsafe asset paths, invalid lists/maps, mismatched page identities and invalid/missing sizes fail closed. Missing JS/shared manifests retain explicit unavailable attribution; valid empty lists are allowed. `routeAttributionAvailable` still describes the legacy combined manifest, while the independent JS/CSS fields describe Next16 evidence. Existing aggregate caps remain unchanged. Neither these build assignments nor Next's own uncompressed diagnostics establish the 150 KiB compressed-route target, lazy-state usage or Web Vitals.

# Public route CSS measurement — AF-R057 / AF-R068

## AF-R068 sampled unobserved CSS — conditional audit measure (3 November 2026)

The Chromium rule-coverage report now provides `measuredUnobservedDecodedBytes` (measured decoded source minus observed used ranges), `sampledCssTextComplete` and `sampledUnobservedPercent`. The percentage exists **only** when every included same-origin Next build sheet supplied source text and the decoded measured denominator is nonzero. Missing source text, empty collections and zero-byte samples yield `null`, never false zero-percent evidence. Duplicate ranges are merged and UTF-16 offsets are converted to decoded UTF-8 byte counts.

This is a **sampled-unobserved share of included Next build stylesheets**, not the amount of CSS safely removable. Inline and cross-origin styles are excluded and counted separately. Hidden, hover, focus, error, menu, zoom and responsive states outside the captured browser sample can all use CSS that appears unobserved. No claim that AF-R068's under-10% target is met; review interaction-state traces before pruning selectors. Do not confuse these decoded CSS bytes with network transfer or Core Web Vitals.



## Next.js 16 build attribution — AF-R047 bounded extension

When Next.js omits `app-build-manifest.json`, `scripts/report-route-bundles.mjs` can now use per-page `page_client-reference-manifest.js` evidence for **assigned, uncompressed on-disk CSS bytes**. The generated wrapper is parsed as JSON data without executing JavaScript. Page identity must match the expected App Router entry; inherited layouts and the page are deduplicated, while sibling/error-only styles are excluded from ordinary routes. Generated global-error/not-found routes use their own source entries.

The fallback keeps `routeAttributionAvailable=false` for the missing legacy combined manifest. See the independent JavaScript follow-up above. Separate fields `cssRouteAttributionAvailable`, `cssMetric`, and `cssRoutes` describe the CSS evidence. Missing client-reference files retain an explicit unavailable result; malformed identity/data/asset paths, inline CSS and invalid or missing asset sizes fail instead of inventing a zero sample. A future manifest-format change needs an explicit tested adapter.

This does not measure compressed transfer, selector use, lazy interaction states or field Web Vitals. The native suite covers wrapper/code rejection, route-group layouts, deduplication, generated error routes, bad paths/shapes/sizes and a disposable CLI build fixture. Compatibility was checked against 61 page manifests in an existing historical build; those bytes are not a current production measurement. Capture the report from the exact current hosted build before recording current-route baselines.

**Checkpoint:** 25 October 2026. This is a reproducible, read-only measurement procedure, not an optimization result or an audit-item closure.

## Release provenance

- Runtime site: PR #433, production SHA `b033e99982caaeb295726bf19df64ca1ffa7f7a3`, Railway deployment `a8d650de-9e24-4569-81d8-58d2b81e297b` SUCCESS, public version and readiness HTTP 200.
- CLI implementation: PR #434, main SHA `771cba2e0c0cfe364962bc8db0f43581f8d958e2`, full hosted CI `40133473638` and ready-state CI `40136256260` SUCCESS. Railway deployment `5d749e49-9b1a-4881-be8d-dd1a19f7e5b0` SKIPPED by file watch patterns: `scripts/**` and `.github/**` are not website build inputs. No runtime release required.
- Historical AF-R057 and AF-R068 remain **Partial/unchecked for complete CSS coverage**; the 149-row canonical ledger is unchanged.

## Capture

From a trusted checkout containing #434, using Node.js 22:

```sh
node --test scripts/test-route-bundle-report.mjs scripts/test-live-route-css.mjs
node scripts/audit-live-route-css.mjs --json > public-route-css-baseline.json
```

The CLI reads only five fixed, public GET routes: `/`, `/our-work`, `/impact`, `/donate`, and `/request-assistance`. It follows the page's same-origin rendered `/_next/static/**.css` links, rejects unexpected response origins or non-CSS content types, reuses each fetched stylesheet once, and counts decoded response bytes per route. It does not read private records, require credentials or initiate a financial transaction.

**Before accepting the JSON** verify that all five routes are represented, have nonzero stylesheet counts when CSS links exist, and no fetch errors occurred. Keep the exact date/time, main SHA, Node version, output and run environment together. If any route fails, record the failure; do not record zero for a missing sample. The CLI exits nonzero on HTTP or content-type errors.

## What may and may not be concluded

| Measurement | What it establishes | What it does not establish |
|---|---|---|
| `routes[].stylesheetCount` | Number of referenced unique CSS files on the initial HTML of that route | Whether selectors are used or how CSS changes during interaction |
| `routes[].cssBytes` | Decoded stylesheet response payload for a route | Compressed transfer bytes, unused style percentages or browser parse time |
| `shared.uniqueStylesheets` and `shared.decodedCssBytes` | Unique CSS set across sampled routes | Sum of actual user-session network transfer, because caching may apply |
| Prior build report aggregate budgets | Whether uncompressed production build JS/CSS remain within CI budgets | Per-route loaded CSS, LCP, INP or CLS |

Initial external inspection observed 3, 4, 3, 6 and 4 linked stylesheets respectively on the five public routes. Attempts to recover precise bytes through external scraping were blocked by rate limiting or payload truncation. **No historical per-route byte baseline is validated yet.** Use the Node CLI output rather than those incomplete external responses.

## Coverage required before optimization

1. Capture the five routes in desktop and narrow-mobile viewports, including key menus, accordions, expanded/closed cards and form state changes. Include 200% and 400% zoom, keyboard focus and reduced motion.
2. Capture actual CSS coverage per interaction in a real browser. Separate truly unused declarations from selectors needed only in hidden, hover, focus, error or responsive states.
3. Target a measured CSS cause, create a failing regression where behavior is at risk, and change only the smallest supported component or route layer. Do not move root stylesheet imports on aggregate-only savings claims.
4. Compare before/after decoded bytes, network transfer, rendered state, focus visibility, color contrast, motion and responsive screenshots; run the repository's full CI and browser acceptance.
5. Do not mark AF-R057 or AF-R068 complete until route/state evidence supports the specific acceptance claim. AF-R042 additionally needs actual assistive-device acceptance; browser emulation is not equivalent.

## Ownership and release policy

One active repository writer. No changes to Razorpay, donation status, case records, credentials, Cloudflare policy, tax or religious content are authorized by this measurement workflow. Keep the production Runtime SHA separate from a merged tooling-only Git SHA when Railway watch patterns intentionally skip a deployment.

## Offline before/after comparison — AF-R047

Capture both trusted, exact-build reports with `node scripts/report-route-bundles.mjs --json --compressed`, saving each to a separate local JSON file. Then run:

```sh
node scripts/compare-route-bundles.mjs baseline.json candidate.json
```

The comparator accepts complete Next.js 16 client-reference JS and CSS assignments with both uncompressed and level-9 gzip measurements. It matches App Router identities, verifies the reported public-route inventory and all four measurement lists, rejects missing/incompatible data or duplicate identities, and emits candidate-minus-baseline byte deltas plus explicit added/removed routes. Distinct filesystem entries with the same public label stay separate. A zero delta means only that the assigned bytes match, not identical content or transfer. Added/removed routes are never treated as zero-byte regressions or savings. This is offline engineering evidence, not a replacement for build budgets, observed network transfer, field Web Vitals or browser acceptance. Legacy combined reports without the required Next16 fields fail explicitly. Preserve source SHAs and build settings alongside both inputs. No automatic performance acceptance or route-level budget claim is made.

## Exact-build CI evidence retention — AF-R047

The production-build job retains the full `report.json` from the existing route reporter with `--json --compressed`, plus `source-sha.txt` from `git rev-parse HEAD` and `node-version.txt`. Only these three files are uploaded to the attempt-specific `route-bundle-evidence-<github.sha>-<run_attempt>` artifact for seven days. The checked-out SHA is the build identity; on a PR it can be a synthetic merge SHA, not necessarily the task branch head. Keep the run ID, PR head and checkout SHA together. The files contain route assignment measurements, not deployed runtime or field Web Vitals. No raw chunks, source maps, environment files, database records or logs are uploaded. The existing client secret scan, raw aggregate budgets and server smoke checks remain mandatory. Obtain both reports from comparable builds before using an offline comparator. This capture does not prove a byte reduction or route-level target acceptance.

## Independent App Router entry inventory — AF-R047

The Next16 fallback report now includes `appPageEntries`, the sorted complete page identity/route-label inventory derived independently from the App Router path manifest. The existing `routes` and `routeCount` remain unique public labels. The comparator checks every supplied inventory identity and route against all four measurement lists; this detects a missing alias even when another entry shares its public label. Duplicate, malformed, inconsistent and incomplete inventories are refused. Older archived reports lacking this field remain comparable as observed deltas, but the output explicitly sets `appPageInventoryVerified: false` unless both reports supply valid independent inventories. The flag certifies cross-list consistency with the supplied manifest-derived inventory, not authenticity of arbitrary JSON or network transfer. Keep the original build SHA and artifact provenance; do not promote AF-R047 or claim savings from this tooling correction.
