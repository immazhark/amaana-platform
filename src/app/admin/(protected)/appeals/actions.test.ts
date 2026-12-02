import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requirePermission: vi.fn(),
  hasPermission: vi.fn(),
  appealFind: vi.fn(),
  updateFind: vi.fn(),
  updateCreate: vi.fn(),
  updateUpdate: vi.fn(),
  updateManyUpdate: vi.fn(),
  auditCreate: vi.fn(),
  transaction: vi.fn(),
  publicationIssues: vi.fn(() => [] as string[]),
  updateAppeal: vi.fn(),
  updateManyAppeal: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  requirePermission: mocks.requirePermission,
  hasPermission: mocks.hasPermission,
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    appeal: { findUniqueOrThrow: mocks.appealFind, update: mocks.updateAppeal, updateMany: mocks.updateManyAppeal },
    appealUpdate: { findUniqueOrThrow: mocks.updateFind, create: mocks.updateCreate, update: mocks.updateUpdate, updateMany: mocks.updateManyUpdate },
    auditEvent: { create: mocks.auditCreate },
    $transaction: mocks.transaction,
  },
}));
vi.mock("@/lib/appeal-publication", () => ({
  getAppealConsentContentIssues: () => [],
  getFirstPublicationIssues: mocks.publicationIssues,
  goalMatchesApprovedPublicTarget: () => true,
}));
vi.mock("@/lib/prisma-transaction", () => ({ withSerializableTransactionRetry: (callback: (tx: unknown) => unknown) => callback((globalThis as typeof globalThis & { __appealTx: unknown }).__appealTx) }));
vi.mock("@/lib/appeal-update-publication", () => ({
  getAppealUpdatePublicationIssues: ({ appealStatus }: { appealStatus: string }) => appealStatus === "PUBLISHED" ? [] : ["Appeal must be actively published."],
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));

import { revalidatePath } from "next/cache";
import { addAppealUpdate, publishAppealUpdate, transitionAppeal, transitionAppealWithFeedback, unpublishAppealUpdate, updateAppeal, updateAppealWithFeedback, updateFeaturing } from "./actions";

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

describe("appeal concurrent mutation guards", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requirePermission.mockResolvedValue({ id: "approver" });
    mocks.hasPermission.mockReturnValue(true);
    mocks.auditCreate.mockResolvedValue({ id: "audit" });
    mocks.updateManyAppeal.mockResolvedValue({ count: 1 });
    (globalThis as typeof globalThis & { __appealTx: unknown }).__appealTx = { appeal: { findUniqueOrThrow: mocks.appealFind, update: mocks.updateAppeal, updateMany: mocks.updateManyAppeal }, appealUpdate: { findUniqueOrThrow: mocks.updateFind, create: mocks.updateCreate, update: mocks.updateUpdate, updateMany: mocks.updateManyUpdate }, auditEvent: { create: mocks.auditCreate } };
  });

  it("rejects a stale same-status content edit using the rendered appeal version", async () => {
    const renderedAt = new Date("2026-09-23T04:00:00.000Z");
    const newerAt = new Date("2026-09-23T04:01:00.000Z");
    mocks.appealFind
      .mockResolvedValueOnce({ status: "DRAFT", updatedAt: newerAt, assistanceRequest: null })
      .mockResolvedValueOnce({ status: "DRAFT", updatedAt: newerAt, assistanceRequest: null });

    await expect(updateAppeal(form({
      id: "appeal-1",
      expectedUpdatedAt: renderedAt.toISOString(),
      title: "Verified medical support",
      slug: "verified-medical-support",
      summary: "A sufficiently detailed verified appeal summary.",
      story: "A sufficiently detailed verified public appeal story for review.",
      goalAmount: "1000",
      category: "MEDICAL",
    }))).rejects.toThrow(/changed while you were reviewing/i);
    expect(mocks.updateManyAppeal).not.toHaveBeenCalled();
    expect(mocks.auditCreate).not.toHaveBeenCalled();
  });

  it("rejects a status transition when the appeal changed after review", async () => {
    mocks.appealFind
      .mockResolvedValueOnce({ status: "UNDER_REVIEW", updatedAt: new Date("2026-09-23T04:00:00.000Z"), goalAmount: 1000, reviewedById: null, publishedAt: null, beneficiaryDisplayName: null, coverImageUrl: null, assistanceRequest: null })
      .mockResolvedValueOnce({ status: "DRAFT", updatedAt: new Date("2026-09-23T04:01:00.000Z"), goalAmount: 1000, reviewedById: null, publishedAt: null, beneficiaryDisplayName: null, coverImageUrl: null, assistanceRequest: null });

    await expect(transitionAppeal(form({ id: "appeal-1", status: "PUBLISHED", expectedUpdatedAt: "2026-09-23T04:00:00.000Z" }))).rejects.toThrow(/changed while you were reviewing/i);
    expect(mocks.updateManyAppeal).not.toHaveBeenCalled();
    expect(mocks.auditCreate).not.toHaveBeenCalled();
  });

  it("rejects same-status workflow transition when the rendered appeal version is stale", async () => {
    const renderedAt = new Date("2026-09-23T04:00:00.000Z");
    const newerAt = new Date("2026-09-23T04:01:00.000Z");
    mocks.appealFind
      .mockResolvedValueOnce({ status: "UNDER_REVIEW", updatedAt: newerAt, goalAmount: 1000, reviewedById: null, publishedAt: null, beneficiaryDisplayName: null, coverImageUrl: null, assistanceRequest: null })
      .mockResolvedValueOnce({ status: "UNDER_REVIEW", updatedAt: newerAt, goalAmount: 1000, reviewedById: null, publishedAt: null, beneficiaryDisplayName: null, coverImageUrl: null, assistanceRequest: null });

    await expect(transitionAppeal(form({ id: "appeal-1", status: "PUBLISHED", expectedUpdatedAt: renderedAt.toISOString() })))
      .rejects.toThrow(/changed while you were reviewing/i);
    expect(mocks.updateManyAppeal).not.toHaveBeenCalled();
    expect(mocks.auditCreate).not.toHaveBeenCalled();
  });

  it("rechecks publication state before featuring", async () => {
    mocks.appealFind
      .mockResolvedValueOnce({ status: "PUBLISHED" })
      .mockResolvedValueOnce({ status: "PAUSED", isFeatured: false, featuredOrder: null, updatedAt: new Date("2026-09-23T04:00:00.000Z") });

    await expect(updateFeaturing(form({ id: "appeal-1", isFeatured: "on", featuredOrder: "1", expectedUpdatedAt: "2026-09-23T04:00:00.000Z" }))).rejects.toThrow(/no longer actively published/i);
    expect(mocks.updateAppeal).not.toHaveBeenCalled();
    expect(mocks.auditCreate).not.toHaveBeenCalled();
  });
});

describe("appeal update publication recovery", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requirePermission.mockResolvedValue({ id: "approver" });
    mocks.appealFind.mockResolvedValue({ slug: "appeal-slug", status: "PUBLISHED", assistanceRequest: null });
    mocks.transaction.mockResolvedValue([]);
    mocks.updateManyUpdate.mockResolvedValue({ count: 1 });
    mocks.hasPermission.mockReturnValue(true);
    (globalThis as typeof globalThis & { __appealTx: unknown }).__appealTx = { appeal: { findUniqueOrThrow: mocks.appealFind, update: mocks.updateAppeal, updateMany: mocks.updateManyAppeal }, appealUpdate: { findUniqueOrThrow: mocks.updateFind, create: mocks.updateCreate, update: mocks.updateUpdate, updateMany: mocks.updateManyUpdate }, auditEvent: { create: mocks.auditCreate } };
  });

  it("rechecks public-update eligibility at creation inside the serialized boundary", async () => {
    mocks.hasPermission.mockReturnValue(true);
    mocks.appealFind
      .mockResolvedValueOnce({ slug: "appeal-slug", status: "PUBLISHED", assistanceRequest: null })
      .mockResolvedValueOnce({ status: "PAUSED", assistanceRequest: null });

    await expect(addAppealUpdate(form({
      id: "appeal-1",
      updateTitle: "A verified update",
      updateContent: "This is a sufficiently detailed privacy-safe campaign update.",
      isPublic: "on",
      privacyReviewed: "on",
    }))).rejects.toThrow(/cannot be published/i);
    expect(mocks.updateCreate).not.toHaveBeenCalled();
    expect(mocks.auditCreate).not.toHaveBeenCalled();
  });

  it("rechecks appeal publication eligibility inside the serialized publish boundary", async () => {
    mocks.appealFind
      .mockResolvedValueOnce({ slug: "appeal-slug", status: "PUBLISHED", assistanceRequest: null })
      .mockResolvedValueOnce({ status: "PAUSED", assistanceRequest: null });
    mocks.updateFind
      .mockResolvedValueOnce({ appealId: "appeal-1", isPublic: false })
      .mockResolvedValueOnce({ appealId: "appeal-1", isPublic: false });

    await expect(publishAppealUpdate(form({ appealId: "appeal-1", updateId: "update-1", privacyReviewed: "on" }))).rejects.toThrow(/cannot be published/i);
    expect(mocks.updateManyUpdate).not.toHaveBeenCalled();
    expect(mocks.auditCreate).not.toHaveBeenCalled();
  });

  it("fails closed when an update publication claim loses a race", async () => {
    mocks.updateFind.mockResolvedValue({ appealId: "appeal-1", isPublic: false });
    mocks.updateManyUpdate.mockResolvedValue({ count: 0 });

    await expect(publishAppealUpdate(form({ appealId: "appeal-1", updateId: "update-1", privacyReviewed: "on" }))).rejects.toThrow(/changed while you were reviewing/i);
    expect(mocks.auditCreate).not.toHaveBeenCalled();
  });

  it("rejects repeat publication instead of resetting the publication timestamp", async () => {
    mocks.updateFind.mockResolvedValue({ appealId: "appeal-1", isPublic: true });

    await expect(publishAppealUpdate(form({ appealId: "appeal-1", updateId: "update-1", privacyReviewed: "on" })))
      .rejects.toThrow("already public");
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("rejects an update that does not belong to the selected appeal", async () => {
    mocks.updateFind.mockResolvedValue({ appealId: "appeal-2", isPublic: false });

    await expect(publishAppealUpdate(form({ appealId: "appeal-1", updateId: "update-1", privacyReviewed: "on" })))
      .rejects.toThrow("does not belong");
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("unpublishes a public update and records the action atomically", async () => {
    mocks.updateFind.mockResolvedValue({ appealId: "appeal-1", isPublic: true });

    await unpublishAppealUpdate(form({ appealId: "appeal-1", updateId: "update-1" }));

    expect(mocks.updateManyUpdate).toHaveBeenCalledWith({ where: { id: "update-1", appealId: "appeal-1", isPublic: true }, data: { isPublic: false, publishedAt: null } });
    expect(mocks.auditCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ action: "appeal.update_unpublished", entityId: "appeal-1" }) });
    expect(mocks.updateManyUpdate).toHaveBeenCalledTimes(1);
  });

  it("withdraws a public update from the public appeal page at once by revalidating that route", async () => {
    mocks.appealFind.mockResolvedValue({ slug: "appeal-slug" });
    mocks.updateFind.mockResolvedValue({ appealId: "appeal-1", isPublic: true });
    vi.mocked(revalidatePath).mockClear();

    await unpublishAppealUpdate(form({ appealId: "appeal-1", updateId: "update-1" }));

    expect(vi.mocked(revalidatePath)).toHaveBeenCalledWith("/appeals/appeal-slug");
    expect(vi.mocked(revalidatePath)).toHaveBeenCalledWith("/appeals");
  });

  it("rejects repeat unpublication of an internal update", async () => {
    mocks.updateFind.mockResolvedValue({ appealId: "appeal-1", isPublic: false });

    await expect(unpublishAppealUpdate(form({ appealId: "appeal-1", updateId: "update-1" })))
      .rejects.toThrow("already internal");
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
});

describe("reviewable appeal form feedback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requirePermission.mockResolvedValue({ id: "synthetic-editor" });
    mocks.hasPermission.mockReturnValue(true);
  });

  it("shows an actionable validation message for a malformed draft without mutation", async () => {
    const result = await updateAppealWithFeedback({ kind: "idle", message: "" }, form({
      id: "synthetic-appeal",
      expectedUpdatedAt: "2026-11-07T08:00:00.000Z",
      title: "Short",
      slug: "valid-slug",
      summary: "Sufficiently long synthetic public summary.",
      story: "Sufficiently long synthetic public story for a test case.",
      goalAmount: "500000",
      category: "MEDICAL",
    }));
    expect(result).toEqual({ kind: "error", message: "Complete all required appeal fields" });
    expect(mocks.appealFind).not.toHaveBeenCalled();
    expect(mocks.updateManyAppeal).not.toHaveBeenCalled();
  });

  it("shows a version error for a stale/missing status form without mutation", async () => {
    const result = await transitionAppealWithFeedback({ kind: "idle", message: "" },
      form({ id: "synthetic-appeal", status: "PUBLISHED", expectedUpdatedAt: "" }));
    expect(result).toEqual({
      kind: "error",
      message: "Appeal workflow version is missing or invalid. Refresh before changing status.",
    });
    expect(mocks.appealFind).not.toHaveBeenCalled();
    expect(mocks.updateManyAppeal).not.toHaveBeenCalled();
  });

  it("does not downgrade unexpected database failures to safe messages", async () => {
    mocks.appealFind.mockRejectedValueOnce(new Error("Synthetic database inaccessible"));
    await expect(updateAppealWithFeedback({ kind: "idle", message: "" }, form({
      id: "synthetic-appeal",
      expectedUpdatedAt: "2026-11-07T08:00:00.000Z",
      title: "Verified synthetic medical support",
      slug: "verified-medical-support",
      summary: "Sufficiently long synthetic public summary.",
      story: "Sufficiently long synthetic public story for a test case.",
      goalAmount: "500000",
      category: "MEDICAL",
    }))).rejects.toThrow("Synthetic database inaccessible");
    expect(mocks.updateManyAppeal).not.toHaveBeenCalled();
  });

  it("fails closed when appeal permissions are unavailable", async () => {
    mocks.requirePermission.mockRejectedValueOnce(new Error("Not authorized"));
    await expect(transitionAppealWithFeedback({ kind: "idle", message: "" },
      form({ id: "synthetic-appeal", status: "PUBLISHED", expectedUpdatedAt: "" })))
      .rejects.toThrow("Not authorized");
    expect(mocks.appealFind).not.toHaveBeenCalled();
  });
  it("returns combined publication prerequisites without changing status", async () => {
    mocks.publicationIssues.mockReturnValueOnce(["Verification record is required.", "Need must be confirmed."]);
    mocks.appealFind.mockResolvedValueOnce({ status: "UNDER_REVIEW", assistanceRequest: null });
    await expect(transitionAppealWithFeedback({ kind: "idle", message: "" }, form({
      id: "synthetic-appeal", status: "PUBLISHED", expectedUpdatedAt: "2026-11-07T08:00:00.000Z",
    }))).resolves.toEqual({ kind: "error", message: "Appeal cannot be published: Verification record is required. Need must be confirmed." });
    expect(mocks.updateManyAppeal).not.toHaveBeenCalled();
  });

  it("rejects an unexpected suffix after an otherwise recoverable message", async () => {
    mocks.appealFind.mockRejectedValueOnce(new Error("Invalid appeal status transition private database details"));
    await expect(transitionAppealWithFeedback({ kind: "idle", message: "" }, form({
      id: "synthetic-appeal", status: "PUBLISHED", expectedUpdatedAt: "2026-11-07T08:00:00.000Z",
    }))).rejects.toThrow("private database details");
  });

  it("reports a successful permitted transition and preserves its audit", async () => {
    const appeal = { status: "DRAFT", updatedAt: new Date("2026-11-07T08:00:00.000Z"), assistanceRequest: null };
    mocks.appealFind.mockResolvedValue(appeal);
    mocks.updateManyAppeal.mockResolvedValue({ count: 1 });
    await expect(transitionAppealWithFeedback({ kind: "idle", message: "" }, form({
      id: "synthetic-appeal", status: "UNDER_REVIEW", expectedUpdatedAt: appeal.updatedAt.toISOString(),
    }))).resolves.toEqual({ kind: "success", message: "Appeal status saved." });
    expect(mocks.auditCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ action: "appeal.status_changed" }) });
  });

  it("rejects an empty publication error rather than reporting safe validation", async () => {
    mocks.appealFind.mockRejectedValueOnce(new Error("Appeal cannot be published: "));
    await expect(transitionAppealWithFeedback({ kind: "idle", message: "" }, form({
      id: "synthetic-appeal", status: "PUBLISHED", expectedUpdatedAt: "2026-11-07T08:00:00.000Z",
    }))).rejects.toThrow("Appeal cannot be published: ");
  });

});
