import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  permission: vi.fn(), refresh: vi.fn(), log: vi.fn(),
  afterRead: null as null | (() => Promise<void>),
}));
vi.mock("@/lib/auth", () => ({ requirePermission: mocks.permission }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.refresh }));
vi.mock("@/lib/server-log", () => ({ logServerError: mocks.log }));
// Keep the actual client and transactions. Only coordinate the first two reads
// so the concurrency case proves overlapping snapshots rather than scheduler luck.
vi.mock("@/lib/prisma", async importOriginal => {
  const original = await importOriginal<typeof import("@/lib/prisma")>();
  return { prisma: original.prisma.$extends({ query: { dataRightsRequest: {
    async findUnique({ args, query }) {
      const row = await query(args);
      await mocks.afterRead?.();
      return row;
    },
  } } }) };
});

import { prisma } from "@/lib/prisma";
import { advanceDataRightsRequestAction, createDataRightsRequestAction } from "./data-requests-actions";

const idle = { kind: "idle", message: "" } as const;
const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.append(name, value);
  return data;
};

describe.skipIf(process.env.AMAANA_DATABASE_TESTS !== "true")("data-rights action PostgreSQL invariants", () => {
  const tag = "synthetic-data-rights-" + randomUUID();
  const absentActor = tag + "-absent";
  let actorId = "";
  let isolatedTargetAccepted = false;

  beforeAll(async () => {
    // Acceptance must precede every query, including cleanup after a failed setup.
    const raw = process.env.DATABASE_URL;
    const refused = () => new Error("Data-rights tests require the disposable loopback amaana PostgreSQL database");
    if (!raw || process.env.CI !== "true") throw refused();
    let url: URL;
    try { url = new URL(raw); } catch { throw refused(); }
    if (url.protocol !== "postgresql:" || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
        url.port !== "5432" || url.pathname !== "/amaana" || url.username !== "postgres" ||
        !url.password || url.search !== "?schema=public" || url.hash || url.href !== raw) throw refused();
    isolatedTargetAccepted = true;
    actorId = (await prisma.user.create({ data: { name: "Synthetic data-rights reviewer", email: tag + "@example.invalid" } })).id;
  });

  beforeEach(() => {
    mocks.permission.mockReset().mockResolvedValue({ id: actorId });
    mocks.refresh.mockReset();
    mocks.log.mockReset();
    mocks.afterRead = null;
  });

  afterAll(async () => {
    mocks.afterRead = null;
    if (!isolatedTargetAccepted) return;
    try {
      if (actorId) {
        await prisma.auditEvent.deleteMany({ where: { actorId } });
        await prisma.dataRightsRequest.deleteMany({ where: { createdById: { in: [actorId, absentActor] } } });
        await prisma.user.delete({ where: { id: actorId } });
      }
    } finally { await prisma.$disconnect(); }
  });

  async function makeRequest(status: "RECEIVED" | "IN_PROGRESS" = "RECEIVED") {
    return prisma.dataRightsRequest.create({ data: {
      reference: tag + "-" + randomUUID(), kind: "ACCESS", status, createdById: actorId,
      dueAt: new Date("2027-01-01T00:00:00.000Z"),
    } });
  }

  it("commits a new case with a minimal audit, without copying private fields", async () => {
    const result = await createDataRightsRequestAction(idle, form({ kind: "ACCESS", relatedReference: "AFD-2026-12345678", note: "Synthetic private intake note" }));
    expect(result.kind).toBe("success");
    const row = await prisma.dataRightsRequest.findFirstOrThrow({ where: { createdById: actorId, note: "Synthetic private intake note" } });
    expect(row).toMatchObject({ status: "RECEIVED", relatedReference: "AFD-2026-12345678", identityCheckedAt: null, closedAt: null });
    expect(row.dueAt.getTime() - row.receivedAt.getTime()).toBe(30 * 86_400_000);
    const events = await prisma.auditEvent.findMany({ where: { entityType: "DataRightsRequest", entityId: row.id } });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ actorId, action: "data_rights.received", metadata: { kind: "ACCESS" } });
    expect(JSON.stringify(events)).not.toMatch(/AFD-2026-12345678|Synthetic private intake note/);
    expect(mocks.refresh).toHaveBeenCalledWith("/admin/retention");
  });

  it("rolls back case creation when the real audit foreign key rejects its actor", async () => {
    mocks.permission.mockResolvedValue({ id: absentActor });
    const result = await createDataRightsRequestAction(idle, form({ kind: "ERASURE" }));
    expect(result).toMatchObject({ kind: "error" });
    expect(result.message).toMatch(/check the register before trying again/i);
    expect(await prisma.dataRightsRequest.count({ where: { createdById: absentActor } })).toBe(0);
    expect(mocks.refresh).not.toHaveBeenCalled();
    expect(mocks.log).toHaveBeenCalledWith("data_rights_create_failed", { errorName: "PrismaClientKnownRequestError" });
  });

  it("rolls back status and closure time when the audit insert fails", async () => {
    const row = await makeRequest("IN_PROGRESS");
    mocks.permission.mockResolvedValue({ id: absentActor });
    const result = await advanceDataRightsRequestAction(idle, form({ id: row.id, status: "COMPLETED" }));
    expect(result.kind).toBe("error");
    expect(await prisma.dataRightsRequest.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({ status: "IN_PROGRESS", closedAt: null, updatedById: null });
    expect(await prisma.auditEvent.count({ where: { entityId: row.id, entityType: "DataRightsRequest" } })).toBe(0);
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it("admits one status change from two overlapping snapshots and rejects the stale retry", async () => {
    const row = await makeRequest();
    let reads = 0;
    let release!: () => void;
    const bothRead = new Promise<void>(resolve => { release = resolve; });
    const timer = setTimeout(release, 2000);
    mocks.afterRead = async () => {
      reads += 1;
      if (reads === 2) release();
      if (reads <= 2) await bothRead;
    };
    let results;
    try {
      results = await Promise.all([1, 2].map(() => advanceDataRightsRequestAction(idle, form({ id: row.id, status: "IDENTITY_CHECKED" }))));
    } finally {
      clearTimeout(timer);
      release();
      mocks.afterRead = null;
    }
    expect(results.map(result => result.kind).sort()).toEqual(["error", "success"]);
    expect(reads).toBeGreaterThanOrEqual(3); // two original reads and a real serializable retry
    expect(results.find(result => result.kind === "error")?.message).toMatch(/not allowed from the current status/i);
    const saved = await prisma.dataRightsRequest.findUniqueOrThrow({ where: { id: row.id } });
    expect(saved).toMatchObject({ status: "IDENTITY_CHECKED", updatedById: actorId, closedAt: null });
    expect(saved.identityCheckedAt).toBeInstanceOf(Date);
    const events = await prisma.auditEvent.findMany({ where: { entityId: row.id, entityType: "DataRightsRequest" } });
    expect(events).toHaveLength(1);
    expect(events[0]?.metadata).toEqual({ from: "RECEIVED", to: "IDENTITY_CHECKED" });
    expect(mocks.refresh).toHaveBeenCalledOnce();
  });

  it.each(["create", "advance"] as const)("keeps committed %s visible as success when refreshing fails", async operation => {
    const existing = operation === "advance" ? await makeRequest("IN_PROGRESS") : null;
    mocks.refresh.mockImplementation(() => { throw new Error("Synthetic private refresh detail"); });
    const result = existing
      ? await advanceDataRightsRequestAction(idle, form({ id: existing.id, status: "COMPLETED" }))
      : await createDataRightsRequestAction(idle, form({ kind: "CORRECTION", note: "Synthetic refresh failure case" }));
    expect(result.kind).toBe("success");
    expect(result.message).toMatch(/reload the register/i);
    const saved = existing
      ? await prisma.dataRightsRequest.findUniqueOrThrow({ where: { id: existing.id } })
      : await prisma.dataRightsRequest.findFirstOrThrow({ where: { createdById: actorId, note: "Synthetic refresh failure case" } });
    expect(saved.status).toBe(existing ? "COMPLETED" : "RECEIVED");
    if (existing) expect(saved.closedAt).toBeInstanceOf(Date);
    expect(await prisma.auditEvent.count({ where: { entityId: saved.id, entityType: "DataRightsRequest" } })).toBe(1);
    expect(JSON.stringify(mocks.log.mock.calls)).not.toContain("Synthetic private refresh detail");
  });

  it("requires permission before either action can mutate stored data", async () => {
    const row = await makeRequest();
    const before = await prisma.dataRightsRequest.count({ where: { createdById: actorId } });
    mocks.permission.mockRejectedValue(new Error("Synthetic permission denied"));
    await expect(createDataRightsRequestAction(idle, form({ kind: "ACCESS" }))).rejects.toThrow("Synthetic permission denied");
    await expect(advanceDataRightsRequestAction(idle, form({ id: row.id, status: "IDENTITY_CHECKED" }))).rejects.toThrow("Synthetic permission denied");
    expect(await prisma.dataRightsRequest.count({ where: { createdById: actorId } })).toBe(before);
    expect(await prisma.dataRightsRequest.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({ status: "RECEIVED", identityCheckedAt: null });
    expect(await prisma.auditEvent.count({ where: { entityId: row.id } })).toBe(0);
    expect(mocks.refresh).not.toHaveBeenCalled();
  });
});
