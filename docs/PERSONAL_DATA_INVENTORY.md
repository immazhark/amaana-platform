# Personal data inventory (AF-CONSENT groundwork)

Prepared 2 December 2026 from `prisma/schema.prisma` and the retention code, for review by the trustees and counsel. It states **what is held and what the code does today**. It does not state legal retention periods, lawful bases or deadlines; those are decisions for counsel and the chartered accountant and are marked **To decide**. Keep this file in step with the schema: add a row in the same PR that adds a personal-data column.

Scope reminder: Amaana accepts domestic INR contributions only; no public donor accounts exist; test data is synthetic only.

## What is held

| Data subject | Where (model: fields) | Why it is held | Who can read it | Retention in code today | To decide |
|---|---|---|---|---|---|
| Person asking for help (applicant) | `AssistanceRequest`: applicantName, email, phone, city, description, internalNotes, applicantMessage, trackingTokenHash | Review and verify a request; tell the applicant the outcome | Staff with `assistance.view` / `assistance.update`; the applicant, via the private tracking link, sees status and the reviewer message only | None automatic | Period after a request closes or is rejected; what is kept in anonymised form for capacity and audit counts |
| Applicant evidence | `AssistanceDocument`: originalName and the private stored file; `AssistanceVerification`: other-funding notes, consent decisions (public name, photo, medical details, institution name, archive) | Verify need; record what may be made public | Staff with assistance permissions; documents only through the authorised admin route | Review reminders and legal-hold actions exist for documents; no automatic deletion | Period per document class; deletion after rejection |
| Donor | `Donation`: donorName, donorEmail, donorPhone, transferEvidenceName, reconciliationNotes, receiptTokenHash | Payment reconciliation, acknowledgement receipt, records | Staff with `donation.view` | None automatic | Period set with the accountant (books and any tax records); what is erased or anonymised afterwards |
| Email recipient | `Notification`: recipient, subject, payload (reference and status only) | Deliver transactional email | Staff with `notification.view` | None automatic for sent rows | Period for delivered and failed rows |
| Staff | `User`: name, email, phone; `Session`: tokenHash; `LoginAttempt`: subjectHash | Run the admin area | Administrators | Login attempts 7 days; sessions expire | Period after a staff member leaves |
| Public team members | `TeamMember`: fullName, photo, email | Public team page | Public (by design) | None | Review on departure; consent to publish photo and name |
| Taleem learners (children) | `TaleemLearner`: fullName and roster records | Run the sponsorship roster | Staff with `assistance.approve` (the Taleem admin area) | None | Guardian consent wording; period after a learner leaves. Children's data needs the most care |
| Appeal beneficiary (public) | `Appeal`: beneficiaryName, beneficiaryDisplayName, beneficiaryLocation | Published only after privacy review and recorded consent | Public once published; withdrawal revalidates the page at once | None | Process for a withdrawal request after publication |
| Abuse controls | `DonationAttempt`: subjectHash (hashed, no raw address) | Rate limiting | Not exposed | 24 hours | None |
| Visitor analytics | Web-vitals aggregates (no identifiers) | Performance | Administrators | 90 days | None |
| Data-rights requester (reference only) | `DataRightsRequest`: reference, kind, status, relatedReference, short staff note, internal target and workflow dates, staff IDs | Staff register of access, correction, erasure and grievance requests; no requester name, email or phone field | Staff with `assistance.approve` on `/admin/retention` | No automatic deletion; the 30-day target is internal, not a legal deadline | Adopted response/retention policy; staff must keep personal details out of notes |

## What the code already does well

- Tracking links store only a hash of the token; comparison is timing-safe, rate-limited and `no-store`.
- Audit rows record that an action happened, never the private text (including the applicant message).
- Email bodies carry a reference and status only.
- Public pages show an appeal only when privacy review and consent permit, and withdrawal takes effect immediately.
- Rate-limit, login and web-vitals ledgers are purged on a schedule by `/api/jobs/retention`.

## Gaps this inventory exposes

1. **No defined retention periods** for applicants, documents, donors or delivered notifications. Only reminders and manual legal-hold exist.
2. **Staff request register exists** on `/admin/retention`, with received, identity-checked, in-progress and closed states plus an audit trail. It records an internal response target; it does not itself verify identity, retrieve or erase a person's records, or establish a statutory deadline. Those operator steps and policy still need qualified review.
3. **No named point of contact for data-protection grievances** is confirmed against the live privacy page; confirm wording with counsel.
4. **Minors**: the Taleem roster holds children's names; consent and guardian wording needs review.
5. **Incident handling**: [the personal-data incident runbook](PERSONAL_DATA_INCIDENT_RUNBOOK.md) exists. Notification decisions and legal timelines remain with the trustees and qualified adviser.

## Proposed next steps (in order)

1. Trustees and counsel fill the **To decide** column. Nothing below needs code until then.
2. Verify the existing staff-only request register and agree its operator procedure. `data-requests-actions.database.test.ts` exercises real PostgreSQL audit rollback, overlapping serializable transitions and committed refresh-failure feedback; permission lookup and cache refresh are isolated test boundaries, not full authentication or browser certification. No public intake form or automatic erasure is added.
3. Implement the agreed retention periods as a dry-run report first (counts only), then as a reviewed deletion job, keeping a legal hold override.
   *Status: the counts-only dry run exists on `/admin/retention` (`src/lib/retention-dry-run.ts`) for the proposed 12-month, 36-month and 12-month periods. It deletes nothing. The deletion job waits for an adopted resolution.*
4. Review the existing incident runbook with the trustees and qualified adviser.
5. Only then review the public privacy page wording against the above.
