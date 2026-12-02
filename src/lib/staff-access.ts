import { withSerializableTransactionRetry } from "@/lib/prisma-transaction";

export class StaffAccessError extends Error {}
export const STAFF_REASON_MIN = 3;
export const STAFF_REASON_MAX = 300;

/**
 * Suspend or reactivate a staff account (personal-data incident runbook, gap closed). A suspended account is refused at
 * session lookup, and suspending also deletes its sessions so a signed-in browser stops working at once. Two lockout guards:
 * nobody changes their own access here, and the last active holder of rbac.manage cannot be suspended. The audit event
 * records who, which account, direction and reason; no credential or session value.
 */
export async function setStaffAccess(input: { targetId: string; actorId: string; to: "SUSPENDED" | "ACTIVE"; reason: string }) {
  const reason = input.reason.trim();
  if (!input.targetId || !input.actorId) throw new StaffAccessError("An account and a signed-in staff member are required.");
  if (input.to !== "SUSPENDED" && input.to !== "ACTIVE") throw new StaffAccessError("Choose suspend or reactivate.");
  if (reason.length < STAFF_REASON_MIN || reason.length > STAFF_REASON_MAX) {
    throw new StaffAccessError(`Give a reason of ${STAFF_REASON_MIN} to ${STAFF_REASON_MAX} characters.`);
  }
  if (input.targetId === input.actorId) throw new StaffAccessError("You cannot change your own access. Ask another administrator.");

  return withSerializableTransactionRetry(async tx => {
    const target = await tx.user.findUnique({ where: { id: input.targetId }, select: { id: true, status: true, name: true } });
    if (!target) throw new StaffAccessError("Account not found.");
    if (target.status === input.to) throw new StaffAccessError(input.to === "SUSPENDED" ? "That account is already suspended." : "That account is already active.");
    if (input.to === "ACTIVE" && target.status === "INVITED") throw new StaffAccessError("An invited account is activated by completing its invitation, not here.");
    if (input.to === "SUSPENDED") {
      const otherAdmins = await tx.user.count({
        where: { id: { not: target.id }, status: "ACTIVE", roles: { some: { role: { permissions: { some: { permission: { key: "rbac.manage" } } } } } } },
      });
      if (otherAdmins === 0) throw new StaffAccessError("This is the last active administrator. Another administrator must stay active.");
    }
    await tx.user.update({ where: { id: target.id }, data: { status: input.to } });
    if (input.to === "SUSPENDED") await tx.session.deleteMany({ where: { userId: target.id } });
    await tx.auditEvent.create({
      data: { actorId: input.actorId, action: input.to === "SUSPENDED" ? "staff.suspend" : "staff.reactivate", entityType: "User", entityId: target.id, metadata: { reason } },
    });
    return { name: target.name, status: input.to };
  });
}
