import { beforeEach, describe, expect, it, vi } from "vitest";
import { redirect } from "next/navigation";
import { createBatch } from "@/lib/distribution-batch";
import { createBatchAction } from "./actions";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn(() => { throw new Error("test redirect"); }) }));
vi.mock("@/lib/auth", () => ({ requirePermission: vi.fn(async () => ({ id: "synthetic-actor" })) }));
vi.mock("@/lib/distribution-batch", () => ({
  BatchError: class BatchError extends Error {},
  createBatch: vi.fn(async () => ({ id: "synthetic-batch" })),
  advanceBatch: vi.fn(), publishBatch: vi.fn(), withdrawBatch: vi.fn(),
}));

function batchForm(from: string, to: string) {
  const form = new FormData();
  form.set("fundId", "synthetic-fund");
  form.set("label", "Synthetic test batch");
  form.set("from", from);
  form.set("to", to);
  return form;
}

describe("distribution batch IST calendar dates", () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([
    ["2026-02-29", "2026-03-05"],
    ["2026-02-30", "2026-03-05"],
    ["2026-04-30", "2026-04-31"],
    ["2026-11-30", "2026-11-31"],
  ])("rejects impossible dates %s to %s before persistence", async (from, to) => {
    await expect(createBatchAction(batchForm(from, to))).rejects.toThrow("test redirect");
    expect(createBatch).not.toHaveBeenCalled();
    expect(redirect).toHaveBeenCalledWith("/admin/funds/batches?notice=Dates%20must%20be%20YYYY-MM-DD.");
  });

  it.each([
    ["2024-02-29", "2024-02-29", "2024-02-28T18:30:00.000Z", "2024-02-29T18:30:00.000Z"],
    ["2026-12-31", "2026-12-31", "2026-12-30T18:30:00.000Z", "2026-12-31T18:30:00.000Z"],
  ])("preserves valid inclusive IST days %s to %s", async (from, to, start, end) => {
    await expect(createBatchAction(batchForm(from, to))).rejects.toThrow("test redirect");
    expect(createBatch).toHaveBeenCalledTimes(1);
    expect(createBatch).toHaveBeenCalledWith({ fundId: "synthetic-fund", label: "Synthetic test batch", windowStart: new Date(start), windowEnd: new Date(end) }, "synthetic-actor");
  });
});
