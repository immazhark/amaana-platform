import { AdminActionFeedbackForm } from "@/components/admin-action-feedback-form";
import { requirePermission } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { STAFF_REASON_MAX, STAFF_REASON_MIN } from "@/lib/staff-access";
import { setStaffAccessAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function StaffAccessPage() {
  const me = await requirePermission("rbac.manage");
  const staff = await prisma.user.findMany({
    orderBy: [{ status: "asc" }, { name: "asc" }],
    take: 200,
    select: { id: true, name: true, email: true, status: true, roles: { select: { role: { select: { name: true } } } } },
  });
  return <main className="admin-page">
    <h1>Staff access</h1>
    <p className="muted">Suspend an account to end access at once: it is signed out and cannot sign in until reactivated. Every change is recorded in the audit history with your reason. You cannot change your own access, and the last active administrator cannot be suspended.</p>
    <div className="admin-table-wrap" tabIndex={0} role="region" aria-label="Staff accounts">
      <table>
        <caption className="sr-only">Staff accounts and their status</caption>
        <thead><tr><th scope="col">Name</th><th scope="col">Email</th><th scope="col">Roles</th><th scope="col">Status</th><th scope="col">Change access</th></tr></thead>
        <tbody>{staff.map(member => <tr key={member.id}>
          <th scope="row">{member.name}</th>
          <td>{member.email}</td>
          <td>{member.roles.map(item => item.role.name).join(", ") || "—"}</td>
          <td>{member.status === "ACTIVE" ? "Active" : member.status === "SUSPENDED" ? "Suspended" : "Invited"}</td>
          <td>{member.id === me.id ? <span className="muted">This is you</span> : member.status === "INVITED" ? <span className="muted">Awaiting invitation</span> : <AdminActionFeedbackForm action={setStaffAccessAction}>
            <input type="hidden" name="userId" value={member.id} />
            <input type="hidden" name="to" value={member.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE"} />
            <label htmlFor={`reason-${member.id}`}>Reason for {member.status === "ACTIVE" ? "suspending" : "reactivating"} {member.name}</label>
            <input id={`reason-${member.id}`} name="reason" required minLength={STAFF_REASON_MIN} maxLength={STAFF_REASON_MAX} />
            <button className="button secondary" type="submit">{member.status === "ACTIVE" ? "Suspend" : "Reactivate"}</button>
          </AdminActionFeedbackForm>}</td>
        </tr>)}</tbody>
      </table>
    </div>
  </main>;
}
