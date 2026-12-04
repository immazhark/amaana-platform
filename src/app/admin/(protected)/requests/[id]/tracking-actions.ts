"use server";

import { revalidatePath } from "next/cache";
import { hasPermission, requirePermission } from "@/lib/auth";
import { logServerError } from "@/lib/server-log";
import { TrackingTokenError, reissueTrackingToken } from "@/lib/tracking-token-reissue";
import type { AdminActionFeedback } from "./actions";

function single(formData: FormData, name: string): string {
  const values = formData.getAll(name);
  if (values.length > 1) throw new TrackingTokenError(`Repeated ${name} fields are not accepted.`);
  return typeof values[0] === "string" ? values[0] : "";
}

/** Staff reissue of an applicant's private tracking token. The old token stops working immediately; the new one is shown once,
 * is not stored, and must be relayed only through a channel verified for that applicant. */
export async function reissueTrackingTokenAction(_previous: AdminActionFeedback, formData: FormData): Promise<AdminActionFeedback> {
  const user = await requirePermission("assistance.approve");
  if (!hasPermission(user, "assistance.update")) return { kind: "error", message: "You do not have permission to reissue a tracking token." };
  try {
    const { referenceNumber, token } = await reissueTrackingToken({
      requestId: single(formData, "requestId").trim(), actorId: user.id, reason: single(formData, "reason"),
    });
    let refreshNotice = "";
    try {
      revalidatePath(`/admin/requests/${single(formData, "requestId").trim()}`);
    } catch (error) {
      logServerError("tracking_token_refresh_failed", { errorName: error instanceof Error ? error.name : "unknown" });
      refreshNotice = "The token was reissued, but the request view could not refresh. Copy the new token before reloading. ";
    }
    return { kind: "success", message: `${refreshNotice}New tracking token for ${referenceNumber}, shown once and not stored. Copy it now and share it only through a channel you have verified for this applicant: ${token}` };
  } catch (error) {
    if (error instanceof TrackingTokenError) return { kind: "error", message: error.message };
    logServerError("tracking_token_reissue_failed", { errorName: error instanceof Error ? error.name : "unknown" });
    return { kind: "error", message: "The token change could not be confirmed. Check the request audit before trying again." };
  }
}
