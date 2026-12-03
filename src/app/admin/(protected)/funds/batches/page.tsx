import { hasPermission, requirePermission } from "@/lib/auth";
import { BATCH_STAGE_LABEL, nextStage } from "@/lib/distribution-batch";
import { prisma } from "@/lib/prisma";
import { advanceBatchAction, createBatchAction, publishBatchAction, withdrawBatchAction } from "./actions";

export const dynamic = "force-dynamic";

const ist = (d: Date) => d.toLocaleDateString("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" });

export default async function BatchesPage({ searchParams }: { searchParams: Promise<{ notice?: string }> }) {
  const user = await requirePermission("donation.view");
  const canEdit = hasPermission(user, "donation.reconcile");
  const { notice } = await searchParams;
  const [funds, batches] = await Promise.all([
    prisma.fund.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
    prisma.distributionBatch.findMany({ orderBy: { createdAt: "desc" }, take: 50, include: { fund: { select: { name: true } } } }),
  ]);
  return (
    <main>
      <h1>Donor distribution status</h1>
      <p>A published batch shows donors in one fund, captured inside its window, a public label and stage. It never lists beneficiaries, cases or amounts.</p>
      {notice ? <p role="status">{notice}</p> : null}
      {canEdit ? (
        <form action={createBatchAction}>
          <h2>New batch</h2>
          <label>Fund<select name="fundId" required>{funds.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
          <label>Public label<input name="label" required minLength={10} maxLength={400} /></label>
          <label>Gifts captured from<input name="from" type="date" required /></label>
          <label>to (inclusive)<input name="to" type="date" required /></label>
          <button type="submit">Save unpublished</button>
        </form>
      ) : null}
      <ul>
        {batches.map(b => {
          const next = nextStage(b.stage);
          return (
            <li key={b.id}>
              <strong>{b.label}</strong> · {b.fund.name} · {ist(b.windowStart)} to {ist(new Date(b.windowEnd.getTime() - 1))} ·{" "}
              {b.withdrawnAt ? "Withdrawn" : b.publishedAt ? BATCH_STAGE_LABEL[b.stage] : "Unpublished"}
              {canEdit && !b.withdrawnAt ? (
                <>
                  {!b.publishedAt ? <form action={publishBatchAction}><input type="hidden" name="id" value={b.id} /><button type="submit">Publish</button></form> : null}
                  {b.publishedAt && next ? <form action={advanceBatchAction}><input type="hidden" name="id" value={b.id} /><button type="submit">Advance to: {BATCH_STAGE_LABEL[next]}</button></form> : null}
                  <form action={withdrawBatchAction}><input type="hidden" name="id" value={b.id} /><button type="submit">Withdraw</button></form>
                </>
              ) : null}
            </li>
          );
        })}
      </ul>
    </main>
  );
}
