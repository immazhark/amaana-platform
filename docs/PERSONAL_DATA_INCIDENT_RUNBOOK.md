# Personal-data incident runbook

Prepared 2 December 2026 (AF-CONSENT step 4). It maps "what may have been exposed" to the controls that actually exist in this codebase. It is an operating guide, not legal advice. **Whether, when and whom to notify, and the timelines, are decisions for the Founder and Managing Trustee with a qualified adviser. This file states no legal deadline.** Companion documents: `docs/PERSONAL_DATA_INVENTORY.md` (what is held), `OPERATIONS.md` (secrets, Cloudflare Access, storage), `docs/LAUNCH_REHEARSAL_RUNBOOK.md` (rollback), `docs/TRANSACTIONAL_EMAIL_RUNBOOK.md` (email).

Never put personal data, tokens, secrets or screenshots of private records into Git, chat or tickets. Keep the incident log in a private place the trustees control, and refer to records by reference number only.

## 1. First hour

1. **Stop the spread, keep the evidence.** Do not delete records, audit rows or logs. Place a legal hold on any private document involved (`/admin/retention`).
2. **Name one incident lead** (the Founder and Managing Trustee unless delegated) and start a dated log: what was noticed, by whom, when, what was done.
3. **Classify** using the table below: which data subjects, which fields, how many, whether the data left our control or was only viewable by the wrong staff member.
4. **Contain** using section 2. Prefer the smallest action that closes the exposure.
5. **Decide on notification** with the adviser (section 4). Record the decision and the reasons.

## 2. Containment by symptom

| What happened | Control that exists | Notes and side effects |
|---|---|---|
| A donor's private acknowledgement link was shared or leaked | Staff reissue on the donation page (`donation.reconcile`). The old link stops working at once | Send the new link only through a channel verified for that donor. The donor can also use `/donations/recover` |
| Suspected exposure of `DONATION_TOKEN_PEPPER` | Rotate it (see `OPERATIONS.md`) | Every existing acknowledgement link and pending recovery code stops working, and donation rate-limit counters reset. Donors recover links through `/donations/recover`. Plan for the support load |
| An applicant's tracking link was shared or leaked | **No per-request control exists.** The tracking hash is set once at submission. For one request, the owner can overwrite that request's `trackingTokenHash` with a random value in the database, which ends the link. For a wide exposure, rotate `ASSISTANCE_TOKEN_PEPPER` | Rotating the pepper invalidates **every** applicant tracking link. Whoever holds a leaked link can see the status and the reviewer message until it is ended |
| Private documents (IDs, medical papers) exposed | Rotate the storage credentials in Railway; confirm the bucket is private; review access history | Never make the bucket public as a shortcut. Place holds on affected documents |
| A staff account is compromised | Remove the person's access in Cloudflare Access, then end their app access: there is **no staff-management screen**, so set the user's `status` away from `ACTIVE` in the database and delete their `Session` rows. App access stops because sessions are honoured only for ACTIVE users | Review `/admin/audit` for everything that account did. The owner needs Railway database access for this step |
| An email went to the wrong person | Cancel pending sends from `/admin/notifications`; do not requeue the message | Email bodies carry a reference and status only, never the applicant message text, but confirm the template involved |
| A code change exposed data | Roll back to the last known-good deployment (`docs/LAUNCH_REHEARSAL_RUNBOOK.md`); confirm with `node scripts/verify-rollback-target.mjs` | Check that no migration blocks the rollback before acting |
| A public page shows a withdrawn or unreviewed record | Withdraw the appeal update in the admin area; withdrawal revalidates the public page immediately | Check the cached page and any search-engine snippet afterwards |
| Payment-provider credentials suspected exposed | Rotate the Razorpay live key and webhook secret; follow `docs/PAYMENT_REFUND_OPERATIONS_RUNBOOK.md` | Coordinate with the provider; never paste secrets anywhere |

## 3. What each kind of record can reveal

Use `docs/PERSONAL_DATA_INVENTORY.md` for the field list. Highest sensitivity first: applicant documents and medical or hardship descriptions; Taleem learner names (children); applicant contact details; donor name, email and phone; staff accounts. Hashed rate-limit and login subjects, and web-vitals aggregates, carry no direct identifiers.

## 4. Decisions to take with the adviser

- Whether the event is reportable, to whom, and by when.
- Whether affected people must be told, and the wording. Do not send identifying details by email; point to the reference and offer a direct contact.
- Whether any regulator, bank, payment provider or insurer must be informed.
- Whether anything must be preserved beyond the normal retention proposals.

## 5. After the incident

1. Close the log with the root cause, the data and people affected (counts, not names) and the actions taken.
2. Fix the cause in code or configuration through the normal PR and CI process, with a regression test.
3. Update this file and the inventory if a control was missing. Add the lesson here rather than creating a dated report.
4. Review the retention proposals: data that no longer needs to be held is data that cannot leak.

## Known gaps (recorded once)

- No staff-management screen to disable an account.
- No staff-facing control to end one applicant's tracking link (a database change today). Worth adding as a small admin action.
- The notification and statutory timelines above are intentionally undefined until the adviser supplies them.
