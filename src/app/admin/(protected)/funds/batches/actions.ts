"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { BatchError, advanceBatch, createBatch, publishBatch, withdrawBatch } from "@/lib/distribution-batch";

const PATH = "/admin/funds/batches";
const text = (formData: FormData, name: string) => {
  const v = formData.getAll(name);
  if (v.length !== 1 || typeof v[0] !== "string") throw new BatchError(`Use a single ${name} field.`);
  return v[0].trim();
};

async function guarded(work: () => Promise<string>): Promise<never> {
  let message: string;
  try { message = await work(); } catch (error) { if (!(error instanceof BatchError)) throw error; message = error.message; }
  revalidatePath(PATH);
  redirect(`${PATH}?notice=${encodeURIComponent(message)}`);
}

const idOf = (formData: FormData) => {
  const id = text(formData, "id");
  if (!/^[A-Za-z0-9_-]{3,64}$/.test(id)) throw new BatchError("Invalid batch.");
  return id;
};

// IST calendar days: the window runs from the start of the first day to the start of the day after the last.
function day(formData: FormData, name: string, plusDays = 0) {
  const raw = text(formData, name);
  const d = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? new Date(`${raw}T00:00:00+05:30`) : new Date(Number.NaN);
  // Date may normalize impossible calendar dates. Compare the original IST day before adding the inclusive end offset.
  if (Number.isNaN(d.getTime()) || new Date(d.getTime() + 19_800_000).toISOString().slice(0, 10) !== raw) {
    throw new BatchError("Dates must be YYYY-MM-DD.");
  }
  return new Date(d.getTime() + plusDays * 86_400_000);
}

export async function createBatchAction(formData: FormData) {
  const user = await requirePermission("donation.reconcile");
  await guarded(async () => {
    await createBatch({ fundId: text(formData, "fundId"), label: text(formData, "label"), windowStart: day(formData, "from"), windowEnd: day(formData, "to", 1) }, user.id);
    return "Saved as unpublished. A second staff member publishes it.";
  });
}
export async function publishBatchAction(formData: FormData) {
  const user = await requirePermission("donation.reconcile");
  await guarded(async () => { await publishBatch(idOf(formData), user.id); return "Published. Donors in the window now see its stage."; });
}
export async function advanceBatchAction(formData: FormData) {
  const user = await requirePermission("donation.reconcile");
  await guarded(async () => { await advanceBatch(idOf(formData), user.id); return "Stage advanced."; });
}
export async function withdrawBatchAction(formData: FormData) {
  const user = await requirePermission("donation.reconcile");
  await guarded(async () => { await withdrawBatch(idOf(formData), user.id); return "Withdrawn. Donors no longer see it."; });
}
