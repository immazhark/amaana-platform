import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  permission: vi.fn(), count: vi.fn(), docs: vi.fn(), history: vi.fn(), schedule: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ requirePermission: mocks.permission }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    assistanceDocument: { count: mocks.count, findMany: mocks.docs },
    auditEvent: { findMany: mocks.history },
    $queryRaw: mocks.schedule,
  dataRightsRequest: { count: async () => 0, findMany: async () => [] },
  },
}));
vi.mock("./actions", () => ({ reviewDocumentRetention: vi.fn() }));
vi.mock("@/lib/retention-dry-run", () => ({ loadRetentionDryRun: async () => [] }));

vi.mock("@/lib/retention-page-evidence", () => ({
  loadRetentionPageEvidence: async (_client: unknown, documents: { id: string; assistanceRequestId: string }[]) => {
    if (!documents.length) return new Map();
    const events = await mocks.history();
    return new Map(documents.map(document => {
      const history = events.filter((event: { entityId?: string; metadata?: { documentId?: string } }) =>
        (!event.entityId || event.entityId === document.assistanceRequestId) && event.metadata?.documentId === document.id);
      const hold = history.find((event: { action: string }) => event.action.includes("legal_hold"));
      const review = history.find((event: { action: string }) => event.action === "assistance.document_retention_reviewed");
      const decision = history[0];
      const conflict = events.some((event: { entityId?: string; action: string; metadata?: { documentId?: string } }) => event.entityId && event.entityId !== document.assistanceRequestId && event.action.includes("legal_hold") && event.metadata?.documentId === document.id);
      return [document.id, {
        documentId: document.id, entityId: document.assistanceRequestId, conflict,
        holdAction: hold?.action ?? null, holdAt: hold?.createdAt ?? null, holdActor: hold?.actor?.name ?? null,
        reviewAt: review?.createdAt ?? null, reviewActor: review?.actor?.name ?? null,
        reviewReason: review?.metadata?.reason ?? null, reviewAfter: review?.metadata?.reviewAfter ?? null,
        decisionAction: decision?.action ?? null, decisionAfter: decision?.metadata?.reviewAfter ?? null,
      }];
    }));
  },
}));

import RetentionReviewPage from "./page";

const syntheticDoc = {
  id: "synthetic-document", assistanceRequestId: "synthetic-request",
  originalName: "Synthetic-private-evidence.pdf", mimeType: "application/pdf",
  sizeBytes: 2048, assistanceRequest: {
    id: "synthetic-request", referenceNumber: "SYNTHETIC-REQ-01",
    applicantName: "Synthetic applicant", status: "CLOSED", appeal: null,
  },
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("TZ", "UTC");
  mocks.permission.mockResolvedValue({ id: "synthetic-retention-approver" });
  mocks.count.mockResolvedValue(1);
  mocks.docs.mockResolvedValue([syntheticDoc]);
  mocks.history.mockResolvedValue([]);
  mocks.schedule.mockResolvedValue([{ held: false, recorded: false, reviewAfter: null, count: 1n }]);
});
afterEach(() => vi.unstubAllEnvs());

describe("private retention review IST audit timestamps", () => {
  it.each([
    ["2026-12-31T18:29:59.000Z", "31/12/2026"],
    ["2026-12-31T18:30:00.000Z", "1/1/2027"],
  ])("shows a review at %s on local day %s", async (utc, date) => {
    mocks.history.mockResolvedValueOnce([{
      id: "synthetic-review", action: "assistance.document_retention_reviewed",
      metadata: { documentId: syntheticDoc.id, reason: "Synthetic review only" },
      actor: { name: "Synthetic reviewer" }, createdAt: new Date(utc),
    }]);
    const html = renderToStaticMarkup(await RetentionReviewPage({ searchParams: Promise.resolve({}) }));
    expect(html).toContain("Synthetic reviewer · " + date);
    expect(mocks.permission).toHaveBeenCalledWith("assistance.approve");
  });

  it("dates the last legal hold by IST without changing the deletion gate", async () => {
    mocks.history.mockResolvedValueOnce([{
      id: "synthetic-hold", action: "assistance.document_legal_hold_placed",
      metadata: { documentId: syntheticDoc.id },
      actor: { name: "Synthetic holder" }, createdAt: new Date("2026-12-31T18:35:00.000Z"),
    }]);
    const html = renderToStaticMarkup(await RetentionReviewPage({ searchParams: Promise.resolve({}) }));
    expect(html).toContain("Placed by Synthetic holder on 1/1/2027");
    expect(html).toContain("Deletion suspended by hold");
    expect(html).toContain("Release legal/audit/safeguarding hold");
  });

  it("rejects a viewer without assistance.approve before accessing private evidence", async () => {
    mocks.permission.mockRejectedValueOnce(new Error("assistance.approve required"));
    await expect(RetentionReviewPage({ searchParams: Promise.resolve({}) }))
      .rejects.toThrow("assistance.approve required");
    expect(mocks.count).not.toHaveBeenCalled();
    expect(mocks.schedule).not.toHaveBeenCalled();
    expect(mocks.docs).not.toHaveBeenCalled();
    expect(mocks.history).not.toHaveBeenCalled();
  });
});

describe("private retention audit-event minimal projection", () => {
  it("fetches only document review fields while keeping the reviewer and hold display", async () => {
    mocks.history.mockResolvedValueOnce([{
      entityId: "synthetic-request",
      action: "assistance.document_legal_hold_placed",
      metadata: { documentId: syntheticDoc.id, reason: "Synthetic legal hold" },
      actor: { name: "Synthetic reviewer" },
      createdAt: new Date("2026-11-10T00:00:00Z"),
    }]);

    const html = renderToStaticMarkup(await RetentionReviewPage({
      searchParams: Promise.resolve({ state: "eligible" }),
    }));

    expect(mocks.permission).toHaveBeenCalledExactlyOnceWith("assistance.approve");
    expect(mocks.history).toHaveBeenCalledOnce();
    expect(html).toContain("Deletion suspended by hold");
    expect(html).toContain("Synthetic reviewer");
    expect(html).toContain("Synthetic-private-evidence.pdf");
  });
});

describe("private retention document minimum projection", () => {
  it("reads only the private document list fields and the existing case relation", async () => {
    const html = renderToStaticMarkup(await RetentionReviewPage({
      searchParams: Promise.resolve({ state: "eligible" }),
    }));
    expect(mocks.permission).toHaveBeenCalledExactlyOnceWith("assistance.approve");
    expect(mocks.docs).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      select: {
        id: true,
        assistanceRequestId: true,
        originalName: true,
        mimeType: true,
        sizeBytes: true,
        assistanceRequest: {
          select: {
            id: true,
            referenceNumber: true,
            applicantName: true,
            status: true,
            createdAt: true,
            appeal: { select: { status: true, title: true } },
          },
        },
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    }));
    expect(html).toContain("Synthetic-private-evidence.pdf");
    expect(html).toContain("SYNTHETIC-REQ-01");
  });
});
