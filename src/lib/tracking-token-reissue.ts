import { createTrackingToken, hashTrackingToken } from "@/lib/assistance";
import { withSerializableTransactionRetry } from "@/lib/prisma-transaction";

/** A message that is safe to show to staff. Anything else that goes wrong is reported generically. */
export class TrackingTokenError extends Error {}

export const TRACKING_REISSUE_REASON_MIN = 3;
export const TRACKING_REISSUE_REASON_MAX = 300;

/**
 * Staff reissue of an applicant's private tracking token (personal-data incident runbook, gap closed).
 *
 * Replaces the stored token hash, so the old token stops working at once: that is the revocation. The new token is returned
 * to the caller exactly once and is never stored in the clear, logged, or written to the audit trail; the audit event records
 * who reissued which request and why, nothing else. Staff must relay the token only through a channel verified for that applicant.
 */
export async function reissueTrackingToken(input: { requestId: string; actorId: string; reason: string }) {
  const reason = input.reason.trim();
  if (!input.requestId || !input.actorId) throw new TrackingTokenError("A request and a signed-in staff member are required.");
  if (reason.length < TRACKING_REISSUE_REASON_MIN || reason.length > TRACKING_REISSUE_REASON_MAX) {
    throw new TrackingTokenError(`Give a reason of ${TRACKING_REISSUE_REASON_MIN} to ${TRACKING_REISSUE_REASON_MAX} characters.`);
  }
  const token = createTrackingToken();
  const trackingTokenHash = hashTrackingToken(token);

  return withSerializableTransactionRetry(async tx => {
    const request = await tx.assistanceRequest.findUnique({ where: { id: input.requestId }, select: { id: true, referenceNumber: true } });
    if (!request) throw new TrackingTokenError("Request not found.");
    await tx.assistanceRequest.update({ where: { id: request.id }, data: { trackingTokenHash } });
    await tx.auditEvent.create({
      data: { actorId: input.actorId, action: "assistance.tracking_token.reissue", entityType: "AssistanceRequest", entityId: request.id, metadata: { reason } },
    });
    return { referenceNumber: request.referenceNumber, token };
  });
}
