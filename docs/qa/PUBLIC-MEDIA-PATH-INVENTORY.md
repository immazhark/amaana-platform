# Public media path inventory (audit W0 A03)

Status: READ-ONLY INVENTORY, 13 Dec 2026, main `1dd7bb12`. No media, flag, database row or original is changed. No legacy rollout (unpublish, redact or regenerate) is proposed before the scoped owner decision on the all-face directive versus the 2 Dec grandfathering of the curated 154 images.

## 1. Serving paths (what reaches a public browser)
| Path | Source | Control found |
|---|---|---|
| `/media/[year]/[filename]` (managed uploads, gallery, covers) | `src/app/media/[year]/[filename]/route.ts` | Per read: DB lookup requires `isPublic = true` and `privacyApprovedAt != null`, plus `canRenderPublicMedia`. Response is `no-store`. Withdrawal therefore takes effect on the next request, subject to any CDN or browser copy made before it. Renditions (`?width`) re-encode with sharp: no metadata kept, only images. |
| Static `public/brand`, `public/hero`, `public/programme-artwork`, `public/media` | repo files, 19 raster images | Shared optimizer cache, long-lived. Not governed by DB flags. Needs a one-time visual and metadata check (see section 3). |
| Next image optimizer | `next.config` `images.localPatterns` | Allows only `/brand/**`, `/hero/**`, `/programme-artwork/**` and `/media/*`. The two-segment `/media/year/key` route is deliberately left out so each read is re-checked. |
| Placeholders | `src/lib/image-placeholder.ts` | Generated while the asset is public and approved, cleared on unpublish, no metadata. |
| Pages that choose media | `about-media`, `appeal-cover-media`, `get-involved-media`, `home-carousel-data`, `public-content`, `public-discovery-data`, `public-media-archive`, `public-page-data`, `sponsorship-media`, `sitemap.ts` (all reference `privacyApprovedAt`) | Each filters on approval. A common helper was not verified; each reader implements its own filter. |

## 2. Publication gate
`mediaPublicationIssues()` in `src/lib/media-governance.ts` blocks publication unless: classification is GREEN, website use is approved, provenance is confirmed, no private document is shown, and consent is not NOT_APPROVED or RESTRICTED. Identifiable **minor or patient** media also needs DOCUMENTED consent and the human `derivativeReviewed` attestation (#1333).

Gaps against the all-face directive (no behaviour changed here):
1. The attestation applies to minors and patients only. Identifiable adult donors, beneficiaries and volunteers are covered only by the GREEN classification and consent status, not by a face-redaction attestation.
2. The attestation is a checkbox. It is not tied to the exact stored file bytes. `scripts/check-public-media-derivative-review.mjs` has the stronger design (review reference, source and derivative SHA-256, face-review enum, metadata review), but it is an offline preflight and is not wired into the publish path. Binding the attestation to the file hash is the safest next step. It needs a schema change, so it is gated.
3. The serve route re-checks `isPublic` and `privacyApprovedAt` but does not re-run `mediaPublicationIssues`. A row published before #1333 stays served. This matches the 2 Dec decision, but it should be recorded as an open item.
4. The curated gallery publish route (`PUBLISH_EXACT_OWNER_CURATED_154`) carries a grandfathered review note. This is not new redaction evidence, and the code says so.

## 3. EXIF and GPS
- Renditions and placeholders strip metadata (sharp re-encode without `withMetadata`).
- The original upload object stays in storage as uploaded. Direct S3 access is not public, so exposure depends on the bucket policy and on every public read going through the route. The bucket policy was not inspected.
- Static `public/` images were not checked for EXIF. Proposed check: a local script that lists `exif`, `xmp` and `iptc` per file with sharp, with synthetic fixtures for the test.

## 4. Social previews and CDN
- Pages set `openGraph` and `twitter` images in 15 or more route files. Whether any of them point to a `/media/` URL was not traced. Any that do are public, cached by crawlers and WhatsApp, and cannot be recalled.
- CDN or Cloudflare caching of `/media/*` was not inspected. The `no-store` header should prevent caching, but a Cloudflare rule can override it. This needs a read-only check of the response headers on a public asset after owner approval of production GET requests.

### Social preview sources traced (A16, 13 Dec 2026)
- Root `opengraph-image.tsx` and `twitter-image.tsx` render the shared brand card (`AmaanaSocialCard`, no photo). Home and programme pages use it through `openGraphShareImages()`.
- **Appeals** (`appeals/[slug]`) always use the brand card, never a beneficiary photo, and set `noindex` for HIGHLY_SENSITIVE or UNVERIFIED appeals. This is the privacy-safe default and is kept. Cost: every appeal shares the same preview. A text-only per-appeal card (title and status, no photo, generic fallback for sensitive appeals) would improve WhatsApp previews without a privacy cost. It is a feature, so it is not built yet.
- **Initiatives** (`our-work/[slug]`) pass `leadImage` from approved public media as the OG and Twitter image, so an image that passes the publication gate becomes a crawler-cached preview. Same gate as the page itself. Withdrawing an image does not recall copies already cached by WhatsApp or search engines.
- Stories and faith pages pass their own images through the same helper.
- Robots: `robots.ts` disallows everything unless `NEXT_PUBLIC_ALLOW_INDEXING` is true for the production URL, and lists private prefixes otherwise. Sitemap and canonical (`alternates.canonical` on 38 pages) are present. `generateMetadata` exists on 16 routes of 72 pages, so about 56 pages rely on static metadata. Not audited one by one.

## 5. Next bounded tasks (none started)
1. Trace OG and Twitter image sources per route, and list which use managed media.
2. Static `public/` image metadata audit, with a synthetic regression test.
3. Design only: bind `derivativeReviewed` to the file SHA-256 and extend the attestation to all identifiable faces. Gated on the schema decision and the scoped owner decision.

## Not checked
Live database rows and counts, storage bucket policy, Cloudflare rules, the real content of any image, and whether the seeded 154 images contain identifiable faces. I looked at no actual beneficiary photo.
