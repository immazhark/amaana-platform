/** A reviewer's note to the applicant, shown only on the private tracking page. Plain text, short, no links or contact
 * channels: the page cannot be a route to phishing or to off-platform collection of sensitive evidence. */
export const APPLICANT_MESSAGE_MAX_LENGTH = 600;

export class ApplicantMessageError extends Error {}

export function normalizeApplicantMessage(raw: FormDataEntryValue | null | undefined): string | null {
  if (raw == null) return null;
  const text = String(raw).replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (!text) return null;
  if (text.length > APPLICANT_MESSAGE_MAX_LENGTH) throw new ApplicantMessageError(`The message to the applicant must be ${APPLICANT_MESSAGE_MAX_LENGTH} characters or fewer.`);
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) throw new ApplicantMessageError("The message to the applicant contains unsupported characters.");
  if (/https?:\/\/|www\.|\b[a-z0-9-]+\.(?:com|org|in|net|io|co|me|ly|app)\b|mailto:|tel:|@[a-z0-9-]+\./i.test(text)) {
    throw new ApplicantMessageError("Do not put links, email addresses or web addresses in the message to the applicant.");
  }
  return text;
}
