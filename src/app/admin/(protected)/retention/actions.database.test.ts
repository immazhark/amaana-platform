import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

type Pause = { name: "find" | "claim" | "hold-read"; skip: number; reached: () => void; resume: Promise<void> };
const mocks = vi.hoisted(() => ({
  permission: vi.fn(), refresh: vi.fn(), deleteObject: vi.fn(),
  pause: null as null | Pause,
  failFinalDelete: false,
}));
vi.mock("@/lib/auth", () => ({ requirePermission: mocks.permission }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.refresh }));
vi.mock("@/lib/storage", () => ({ deletePrivateDocumentObject: mocks.deleteObject }));
// Keep the actual client and transactions. A one-shot pause point forces each
// interleaving instead of relying on scheduler timing.
vi.mock("@/lib/prisma", async importOriginal => {
  const original = await importOriginal<typeof import("@/lib/prisma")>();
  const hold = async (name: Pause["name"]) => {
    const pause = mocks.pause;
    if (pause?.name !== name) return;
    if (pause.skip > 0) { pause.skip--; return; }
    mocks.pause = null;
    pause.reached();
    await pause.resume;
  };
  return { prisma: original.prisma.$extends({ query: { assistanceDocument: {
    async findUniqueOrThrow({ args, query }) { const row = await query(args); await hold("find"); return row; },
    async updateMany({ args, query }) { const result = await query(args); await hold("claim"); return result; },
    async delete({ args, query }) {
      if (mocks.failFinalDelete) {
        mocks.failFinalDelete = false;
        throw new Error("synthetic final delete failure");
      }
      return query(args);
    },
  }, auditEvent: {
    async findFirst({ args, query }) { const row = await query(args); await hold("hold-read"); return row; },
  } } }) };
});

import { prisma } from "@/lib/prisma";
import { reviewDocumentRetention } from "./actions";

function pauseAt(name: Pause["name"], skip = 0) {
  let reached!: () => void;
  let resume!: () => void;
  const reachedPromise = new Promise<void>(resolve => { reached = resolve; });
  mocks.pause = { name, skip, reached, resume: new Promise<void>(resolve => { resume = resolve; }) };
  return { reached: reachedPromise, resume };
}

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.append(name, value);
  return data;
};
const deletion = (documentId: string) => form({ documentId, decision: "DELETE", deleteConfirmation: "DELETE", reason: "Synthetic purpose completed" });
const placeHold = (documentId: string) => form({ documentId, decision: "PLACE_HOLD", reason: "Synthetic safeguarding hold", expectedHoldAction: "", expectedHoldCreatedAt: "" });

describe.skipIf(process.env.AMAANA_DATABASE_TESTS !== "true")("retention hold/deletion claim PostgreSQL boundary (#523)", () => {
  const tag = "synthetic-retention-claim-" + randomUUID();
  let actorId = "";
  let isolatedTargetAccepted = false;

  beforeAll(async () => {
    // Acceptance must precede every query, including cleanup after a failed setup.
    const raw = process.env.DATABASE_URL;
    const refused = () => new Error("Retention claim tests require the disposable loopback amaana PostgreSQL database");
    if (!raw || process.env.CI !== "true") throw refused();
    let url: URL;
    try { url = new URL(raw); } catch { throw refused(); }
    if (url.protocol !== "postgresql:" || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
        url.port !== "5432" || url.pathname !== "/amaana" || url.username !== "postgres" ||
        !url.password || url.search !== "?schema=public" || url.hash || url.href !== raw) throw refused();
    isolatedTargetAccepted = true;
    actorId = (await prisma.user.create({ data: { name: "Synthetic retention reviewer", email: tag + "@example.invalid" } })).id;
  });

  beforeEach(() => {
    mocks.permission.mockReset().mockResolvedValue({ id: actorId });
    mocks.refresh.mockReset();
    mocks.deleteObject.mockReset().mockResolvedValue(undefined);
    mocks.pause = null;
    mocks.failFinalDelete = false;
  });

  afterAll(async () => {
    mocks.pause = null;
    if (!isolatedTargetAccepted) return;
    try {
      if (actorId) {
        await prisma.auditEvent.deleteMany({ where: { actorId } });
        await prisma.assistanceRequest.deleteMany({ where: { referenceNumber: { startsWith: tag } } });
        await prisma.user.delete({ where: { id: actorId } });
      }
    } finally { await prisma.$disconnect(); }
  });

  async function closedDocument() {
    const request = await prisma.assistanceRequest.create({ data: {
      referenceNumber: tag + "-" + randomUUID(), applicantName: "Synthetic applicant", phone: "+910000000000",
      city: "Hyderabad", category: "OTHER", description: "Disposable retention claim test",
      consentGivenAt: new Date("2026-01-01T00:00:00.000Z"), trackingTokenHash: "0".repeat(64), status: "CLOSED",
    } });
    return prisma.assistanceDocument.create({ data: {
      assistanceRequestId: request.id, objectKey: `assistance/${request.id}/${randomUUID()}.pdf`,
      originalName: "synthetic.pdf", mimeType: "application/pdf", sizeBytes: 1,
    } });
  }

  const events = (documentId: string, action: string) => prisma.auditEvent.count({
    where: { actorId, action, metadata: { path: ["documentId"], equals: documentId } },
  });

  async function untilLockWait() {
    for (let attempt = 0; attempt < 100; attempt++) {
      const [row] = await prisma.$queryRaw<{ waiting: bigint }[]>`SELECT count(*)::bigint AS waiting FROM pg_locks WHERE NOT granted`;
      if (row && row.waiting > 0n) return;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    throw new Error("The competing transaction never waited on the claimed row");
  }

  async function holdBeforeClaim(gateName: "find" | "hold-read", skip = 0) {
    const document = await closedDocument();
    const gate = pauseAt(gateName, skip);
    // Observe the outcome immediately so a rejected action cannot become an
    // unhandled rejection while the competing operation is in progress.
    const deleting = Promise.allSettled([reviewDocumentRetention(deletion(document.id))]);
    await gate.reached;
    try {
      await reviewDocumentRetention(placeHold(document.id));
    } finally {
      gate.resume();
    }

    const [result] = await deleting;
    // Verify persisted state and the external boundary before message wording.
    expect(mocks.deleteObject).not.toHaveBeenCalled();
    expect(await prisma.assistanceDocument.count({ where: { id: document.id } })).toBe(1);
    expect(await events(document.id, "assistance.document_deletion_started")).toBe(0);
    expect(await events(document.id, "assistance.document_deleted")).toBe(0);
    expect(await events(document.id, "assistance.document_legal_hold_placed")).toBe(1);
    expect(result.status).toBe("rejected");
    if (result.status !== "rejected") throw new Error("Deletion was not refused");
    expect(result.reason).toBeInstanceOf(Error);
    return (result.reason as Error).message;
  }

  it("hold committed after the operator read but before the initial hold check prevents deletion", async () => {
    expect(await holdBeforeClaim("find")).toBe("Release the legal/audit/safeguarding hold before deletion");
  });

  it("hold committed after the transactional hold read but before the claim prevents deletion", async () => {
    // Skip the outer hold lookup. Pause after the second lookup has read
    // the unheld state inside the deletion transaction, before its row write.
    expect(await holdBeforeClaim("hold-read", 1)).toMatch(/changed while you were reviewing|placed under hold/);
  });

  it("hold attempted while the deletion claim is uncommitted never records an effective hold", async () => {
    const document = await closedDocument();
    const gate = pauseAt("claim");
    const deleting = reviewDocumentRetention(deletion(document.id));
    await gate.reached;
    const holding = reviewDocumentRetention(placeHold(document.id));
    await untilLockWait();
    gate.resume();

    await deleting;
    await expect(holding).rejects.toThrow();
    expect(mocks.deleteObject).toHaveBeenCalledTimes(1);
    expect(await prisma.assistanceDocument.count({ where: { id: document.id } })).toBe(0);
    expect(await events(document.id, "assistance.document_legal_hold_placed")).toBe(0);
  });

  it("concurrent deletions claim once and delete storage once", async () => {
    const document = await closedDocument();
    const gate = pauseAt("claim");
    const first = reviewDocumentRetention(deletion(document.id));
    await gate.reached;
    const second = reviewDocumentRetention(deletion(document.id));
    await untilLockWait();
    gate.resume();

    const results = await Promise.allSettled([first, second]);
    expect(results.map(result => result.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(mocks.deleteObject).toHaveBeenCalledTimes(1);
    expect(await events(document.id, "assistance.document_deletion_started")).toBe(1);
  });

  it("a second deletion cannot claim again while the first committed claim is deleting storage", async () => {
    const document = await closedDocument();
    let entered!: () => void;
    let resume!: () => void;
    const enteredPromise = new Promise<void>(resolve => { entered = resolve; });
    const storagePending = new Promise<void>(resolve => { resume = resolve; });
    mocks.deleteObject.mockImplementationOnce(async () => {
      entered();
      await storagePending;
    });

    const first = Promise.allSettled([reviewDocumentRetention(deletion(document.id))]);
    await enteredPromise;
    let second: PromiseSettledResult<unknown>[] = [];
    try {
      // The first transaction has committed but its external operation is
      // deliberately incomplete. A new operator read must not create another
      // irreversible claim or dispatch a duplicate storage deletion.
      expect(await events(document.id, "assistance.document_deletion_started")).toBe(1);
      second = await Promise.allSettled([reviewDocumentRetention(deletion(document.id))]);
    } finally {
      resume();
      await first;
    }

    const [original] = await first;
    expect(await events(document.id, "assistance.document_deletion_started")).toBe(1);
    expect(mocks.deleteObject).toHaveBeenCalledTimes(1);
    expect(await events(document.id, "assistance.document_deleted")).toBe(1);
    expect(await prisma.assistanceDocument.count({ where: { id: document.id } })).toBe(0);
    expect(original.status).toBe("fulfilled");
    expect(second[0]?.status).toBe("rejected");
  });

  it("reopening before the claim prevents deletion", async () => {
    const document = await closedDocument();
    const gate = pauseAt("find");
    const deleting = reviewDocumentRetention(deletion(document.id));
    await gate.reached;
    await prisma.assistanceRequest.update({ where: { id: document.assistanceRequestId }, data: { status: "UNDER_VERIFICATION" } });
    gate.resume();

    await expect(deleting).rejects.toThrow(/request or linked appeal changed/);
    expect(mocks.deleteObject).not.toHaveBeenCalled();
    expect(await events(document.id, "assistance.document_deletion_started")).toBe(0);
  });

  it("storage failure keeps the claim, refuses a later hold, and an identical retry completes", async () => {
    const document = await closedDocument();
    mocks.deleteObject.mockRejectedValueOnce(new Error("synthetic storage outage"));
    await expect(reviewDocumentRetention(deletion(document.id))).rejects.toThrow("synthetic storage outage");
    expect(await prisma.assistanceDocument.count({ where: { id: document.id } })).toBe(1);

    const claim = await prisma.auditEvent.findFirstOrThrow({
      where: { actorId, action: "assistance.document_deletion_started", metadata: { path: ["documentId"], equals: document.id } },
      select: { id: true },
    });
    const recovery = await prisma.auditEvent.findFirstOrThrow({
      where: { actorId, action: "assistance.document_deletion_retryable", metadata: { path: ["documentId"], equals: document.id } },
      select: { metadata: true },
    });
    expect(recovery.metadata).toEqual({ documentId: document.id, claimId: claim.id });
    await expect(reviewDocumentRetention(placeHold(document.id))).rejects.toThrow(/deletion of this evidence has already started/i);
    expect(await events(document.id, "assistance.document_legal_hold_placed")).toBe(0);

    await reviewDocumentRetention(deletion(document.id));
    expect(mocks.deleteObject).toHaveBeenCalledTimes(2);
    expect(await prisma.assistanceDocument.count({ where: { id: document.id } })).toBe(0);
    expect(await events(document.id, "assistance.document_deleted")).toBe(1);
  });

  it("a final database delete failure records retry eligibility without claiming completion", async () => {
    const document = await closedDocument();
    mocks.failFinalDelete = true;
    await expect(reviewDocumentRetention(deletion(document.id))).rejects.toThrow("synthetic final delete failure");
    expect(await prisma.assistanceDocument.count({ where: { id: document.id } })).toBe(1);
    expect(await events(document.id, "assistance.document_deletion_started")).toBe(1);
    expect(await events(document.id, "assistance.document_deletion_retryable")).toBe(1);
    expect(await events(document.id, "assistance.document_deleted")).toBe(0);
    await reviewDocumentRetention(deletion(document.id));
    expect(mocks.deleteObject).toHaveBeenCalledTimes(2);
    expect(await prisma.assistanceDocument.count({ where: { id: document.id } })).toBe(0);
    expect(await events(document.id, "assistance.document_deleted")).toBe(1);
  });
});
