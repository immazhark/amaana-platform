"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth";
import { logServerError } from "@/lib/server-log";
import { StaffAccessError, setStaffAccess } from "@/lib/staff-access";
import type { AdminActionFeedback } from "../requests/[id]/actions";

function single(formData: FormData, name: string): string {
  const values = formData.getAll(name);
  if (values.length > 1) throw new StaffAccessError(`Repeated ${name} fields are not accepted.`);
  return typeof values[0] === "string" ? values[0] : "";
}

/** Suspend or reactivate a staff account. Only rbac.manage holders may use it; lockout guards live in setStaffAccess. */
export async function setStaffAccessAction(_previous: AdminActionFeedback, formData: FormData): Promise<AdminActionFeedback> {
  const user = await requirePermission("rbac.manage");
  try {
    const to = single(formData, "to");
    const result = await setStaffAccess({
      targetId: single(formData, "userId").trim(), actorId: user.id, to: to === "ACTIVE" ? "ACTIVE" : to === "SUSPENDED" ? "SUSPENDED" : (() => { throw new StaffAccessError("Choose suspend or reactivate."); })(),
      reason: single(formData, "reason"),
    });
    let refreshNotice = "";
    try {
      revalidatePath("/admin/staff");
    } catch (error) {
      logServerError("staff_access_refresh_failed", { errorName: error instanceof Error ? error.name : "unknown" });
      refreshNotice = " Reload the staff register to see the saved change.";
    }
    const message = result.status === "SUSPENDED" ? `${result.name} is suspended and signed out.` : `${result.name} is active again.`;
    return { kind: "success", message: message + refreshNotice };
  } catch (error) {
    if (error instanceof StaffAccessError) return { kind: "error", message: error.message };
    logServerError("staff_access_change_failed", { errorName: error instanceof Error ? error.name : "unknown" });
    return { kind: "error", message: "The access change could not be confirmed. Check the staff register before trying again." };
  }
}
