"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth";
import type { AdminActionFeedback } from "../requests/[id]/actions";
import {
  DataRightsError, assertTransition, createDataRightsReference, dataRightsDueAt, parseNewDataRightsRequest, type DataRightsStatusValue,
} from "@/lib/data-rights-request";
import { withSerializableTransactionRetry } from "@/lib/prisma-transaction";
import { logServerError } from "@/lib/server-log";

function field(formData: FormData, name: string) {
  const values = formData.getAll(name);
  if (values.length > 1) throw new DataRightsError(`Repeated ${name} fields are not accepted.`);
  return values[0] ?? "";
}

// A committed write must not be reported as failed if refreshing the view fails.
function refreshAfterCommit(): string {
  try {
    revalidatePath("/admin/retention");
    return "";
  } catch (error) {
    logServerError("data_rights_refresh_failed", { errorName: error instanceof Error ? error.name : "unknown" });
    return " Reload the register to see the saved change.";
  }
}

/** Log a request to see, correct or erase data, or a grievance. Staff-only; stores no requester personal details. */
export async function createDataRightsRequestAction(_previous: AdminActionFeedback, formData: FormData): Promise<AdminActionFeedback> {
  const user = await requirePermission("assistance.approve");
  try {
    const input = parseNewDataRightsRequest({ kind: field(formData, "kind"), relatedReference: field(formData, "relatedReference"), note: field(formData, "note") });
    const receivedAt = new Date();
    const created = await withSerializableTransactionRetry(async tx => {
      const row = await tx.dataRightsRequest.create({
        data: { reference: createDataRightsReference(receivedAt), ...input, receivedAt, dueAt: dataRightsDueAt(receivedAt), createdById: user.id },
        select: { id: true, reference: true },
      });
      // The audit trail records that a case exists and its kind, never the note or the related reference.
      await tx.auditEvent.create({ data: { actorId: user.id, action: "data_rights.received", entityType: "DataRightsRequest", entityId: row.id, metadata: { kind: input.kind } } });
      return row;
    });
    return { kind: "success", message: `Logged ${created.reference}. Check the requester's identity before acting on it.${refreshAfterCommit()}` };
  } catch (error) {
    if (error instanceof DataRightsError) return { kind: "error", message: error.message };
    logServerError("data_rights_create_failed", { errorName: error instanceof Error ? error.name : "unknown" });
    return { kind: "error", message: "The request could not be confirmed. Check the register before trying again." };
  }
}

/** Move a case forward. The status is re-read inside the transaction, so a stale form cannot skip or repeat a step. */
export async function advanceDataRightsRequestAction(_previous: AdminActionFeedback, formData: FormData): Promise<AdminActionFeedback> {
  const user = await requirePermission("assistance.approve");
  try {
    const id = String(field(formData, "id")).trim();
    const to = String(field(formData, "status"));
    if (!id) throw new DataRightsError("Choose a request.");
    const reference = await withSerializableTransactionRetry(async tx => {
      const current = await tx.dataRightsRequest.findUnique({ where: { id }, select: { id: true, reference: true, status: true } });
      if (!current) throw new DataRightsError("That request no longer exists.");
      const next = assertTransition(current.status as DataRightsStatusValue, to);
      const now = new Date();
      await tx.dataRightsRequest.update({
        where: { id },
        data: {
          status: next, updatedById: user.id,
          ...(next === "IDENTITY_CHECKED" ? { identityCheckedAt: now } : {}),
          ...(next === "COMPLETED" || next === "REFUSED" ? { closedAt: now } : {}),
        },
      });
      await tx.auditEvent.create({ data: { actorId: user.id, action: "data_rights.status_changed", entityType: "DataRightsRequest", entityId: id, metadata: { from: current.status, to: next } } });
      return current.reference;
    });
    return { kind: "success", message: `${reference} moved to ${to.replaceAll("_", " ").toLowerCase()}.${refreshAfterCommit()}` };
  } catch (error) {
    if (error instanceof DataRightsError) return { kind: "error", message: error.message };
    logServerError("data_rights_advance_failed", { errorName: error instanceof Error ? error.name : "unknown" });
    return { kind: "error", message: "The status change could not be confirmed. Check the register before trying again." };
  }
}
