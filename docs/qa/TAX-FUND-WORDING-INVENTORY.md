# Tax, fund and receipt wording inventory (audit W0 A02/A07)

Status: READ-ONLY INVENTORY, 13 Dec 2026, main `1dd7bb12`. No public copy is changed by this document. Every change below needs CA, scholar or owner decision first. The 80G reconciliation stays `OPEN_LEGAL_RECONCILIATION` (`docs/AMAANA_CANONICAL_FACTS.md` section 5).

## 1. 80G and receipt wording: where it appears
Two statements recur, and they are consistent with each other:
- (a) Amaana holds **provisional** 80G approval (Form 10AC, 26 Jan 2026, AY 2026-27 to 2028-29) and 12A/12AB is provisional.
- (b) The platform issues an **ordinary acknowledgement**, not an 80G certificate, not Form 10BE, and it does not state that a deduction is available.

| Surface | File | Says |
|---|---|---|
| `/give` | `src/app/give/page.tsx:63` via `complianceCopy.tax` | (a) plus "Tax treatment depends on applicable law, donor eligibility and valid receipt/compliance requirements." It does NOT repeat (b). |
| `/give` general review | `src/components/giving/GeneralGivingReview.tsx` | "does not confirm a contribution, tax deduction or payment-provider acceptance" |
| `/donate/[slug]` | `src/app/donate/[slug]/page.tsx:46` | (b) only |
| Donation form | `src/components/donation-form-copy.tsx:52` | (b) |
| Compliance page | `src/app/compliance/page.tsx` | (a) and (b), in full |
| Donation policy | `src/app/donation-policy/page.tsx:20` | (a) and (b) |
| Master copy | `src/lib/master-copy.ts:51` | (a) |
| Organization copy | `src/lib/organization-copy.ts:28` | (a) |
| Verification FAQ | `src/lib/verification-faq.ts:24` | (b) and (a) |
| Acknowledgement PDF | `src/lib/acknowledgement-pdf.ts:22` | (b), plus "does not state that any deduction is available" |
| Email and SMS templates | `src/lib/notification-templates.ts:71,75,85` | (b) |
| Acknowledgement page | `src/components/donation-acknowledgement-client.tsx:88` | (b) |
| Receipt recovery | `src/app/donations/recover/page.tsx:10` | (b) |
| Medical appeal | `src/components/reviewed-medical-appeal.tsx:74` | (b) |
| Taleem | `src/components/taleem-sponsorship/taleem-sponsorship-copy.tsx` | (b) and reallocation (see 3) |

### Findings
1. `/give` is the only donor-facing money page that states (a) without (b). A reader can take "provisional 80G approval" as a promise of a deduction. `/donate/[slug]` states (b) without (a). Proposed control: one shared sentence pair, used on both pages and drawn from `master-copy.ts`, so the two cannot drift. Needs owner or CA approval of the exact text.
2. Wording uses "Section 80G" and "Form 10BE" only. There is **no reference to Form 113 or Form 114 anywhere in `src`** or in the canonical facts. The new-Act form and section names for approval and donation statements are not recorded. Do not guess them: the CA must supply the exact new-Act terms and whether the old names stay valid for AY 2026-27 to 2028-29. Until then, leave the current terms unchanged.
3. No page claims a certificate, a final approval or a guaranteed deduction. No change is needed for safety. Findings 1 and 2 are consistency and currency work only.

## 2. Purpose, fund and Zakat statements
- Only Zakat, non-Zakat and normal Sadaqah intentions appear in the checked files. No donor wall, Urdu or Telugu surface was seen in this grep. A full route walk is part of the A14 journey audit.
- `src/app/refund-policy/page.tsx:19`: "does not silently redirect donor intent. Designated and Zakat-related refund or reallocation questions require additional review."

## 3. "Nearest similar purpose" clause
Appears in two places, with the same promise:
- `src/components/fund-giving/fund-giving-checkout.tsx:121` (funds)
- `src/components/taleem-sponsorship/taleem-sponsorship-copy.tsx:15` (Taleem)

Text: "If a fund is fully funded or its purpose cannot go ahead, your gift goes to the nearest similar purpose and is recorded in our ledger. Zakat is never moved to a different purpose without your permission."

Risks for the decision-makers:
- It says "nearest similar purpose" without defining who decides or by what rule. The refund policy says reallocation needs review, which is a weaker promise. The two should agree.
- For non-Zakat gifts it is a unilateral reallocation clause. A scholar and the trustees should confirm it. The CA should confirm it against the separate-funds accounting.
- The Zakat sentence is consistent with the refund policy.
- Appeal close is a separate mechanism. A14 will check whether a closed appeal refuses new gifts or reallocates them.

Proposed decision list (not applied): (i) keep, define or remove the clause; (ii) one canonical sentence shared by funds, Taleem and the refund policy; (iii) whether a donor can ask for a refund instead.

## 4. Controls to add after approval
- A unit test that every donor-facing money surface imports its tax sentence from one source, so a copy change cannot split them. Existing tests, for example `verification-faq.test.tsx`, only cover single surfaces.
- Do not touch the canonical facts register until the CA answers.

## Not checked
Rendered pages, PDFs and email HTML as delivered; `src/content`, seed data and database copy (seeded campaign text can differ from source); docs and static files under `public/`; admin-written appeal text. The grep matched "80G" and "nearest similar" in `src`, so a differently phrased claim could be missed.
