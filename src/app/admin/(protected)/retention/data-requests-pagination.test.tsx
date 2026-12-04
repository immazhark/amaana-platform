import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ permission: vi.fn(), count: vi.fn(), requests: vi.fn(), documents: vi.fn(), log: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requirePermission: mocks.permission }));
vi.mock("@/lib/server-log", () => ({ logServerError: mocks.log }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  dataRightsRequest: { count: mocks.count, findMany: mocks.requests },
  assistanceDocument: { count: async () => 151, findMany: mocks.documents },
} }));
vi.mock("./actions", () => ({ reviewDocumentRetention: vi.fn() }));
vi.mock("./data-requests-actions", () => ({ createDataRightsRequestAction: vi.fn(), advanceDataRightsRequestAction: vi.fn() }));
vi.mock("@/lib/retention-dry-run", () => ({ loadRetentionDryRun: async () => [] }));
vi.mock("@/lib/retention-page-evidence", () => ({ loadRetentionPageEvidence: async () => new Map() }));
vi.mock("@/lib/retention-review", async importOriginal => ({
  ...(await importOriginal<typeof import("@/lib/retention-review")>()),
  loadRetentionScheduleSummary: async () => ({ total: 0, due: 0, upcoming: 0, unreviewed: 0, unscheduled: 0, invalid: 0, held: 0 }),
}));

import RetentionReviewPage from "./page";

const rows = Array.from({ length: 101 }, (_, index) => ({
  id: "synthetic-request-" + String(index + 1).padStart(3, "0"),
  reference: "DSR-SYNTHETIC-" + String(index + 1).padStart(3, "0"), kind: "ACCESS", status: "RECEIVED",
  receivedAt: new Date("2026-12-01T00:00:00.000Z"), dueAt: new Date("2027-01-01T00:00:00.000Z"),
  relatedReference: null, note: "PRIVATE_SYNTHETIC_NOTE_NOT_FOR_DISPLAY",
}));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.permission.mockResolvedValue({ id: "synthetic-approver" });
  mocks.count.mockResolvedValue(rows.length);
  mocks.requests.mockImplementation(async ({ skip = 0, take }: { skip?: number; take: number }) => rows.slice(skip, skip + take));
  mocks.documents.mockResolvedValue([]);
});

function links(html: string, label: string) {
  const nav = [...html.matchAll(/<nav\b[^>]*aria-label="([^"]+)"[^>]*>([\s\S]*?)<\/nav>/g)].find(match => match[1] === label);
  return [...(nav?.[2] ?? "").matchAll(/href="([^"]+)"/g)].map(match => new URL(match[1]!.replaceAll("&amp;", "&"), "https://example.invalid"));
}

describe("independent data-rights register pagination", () => {
  it("makes every one of 101 cases and its update control reachable in deterministic bounded pages", async () => {
    const seen = new Set<string>();
    for (const requestsPage of ["1", "2", "3"]) {
      const html = renderToStaticMarkup(await RetentionReviewPage({ searchParams: Promise.resolve({ requestsPage }) }));
      const ids = [...html.matchAll(/name="id" value="(synthetic-request-\d+)"/g)].map(match => match[1]!);
      expect(ids.length).toBeLessThanOrEqual(50);
      for (const id of ids) { expect(seen.has(id)).toBe(false); seen.add(id); }
      expect(html).toContain(`Request page ${requestsPage} of 3`);
      expect(html).not.toContain("PRIVATE_SYNTHETIC_NOTE_NOT_FOR_DISPLAY");
    }
    expect(seen.size).toBe(101);
    expect(seen.has("synthetic-request-101")).toBe(true);
    expect(mocks.requests.mock.calls.map(([query]) => [query.skip, query.take])).toEqual([[0, 50], [50, 50], [100, 50]]);
    for (const [query] of mocks.requests.mock.calls) {
      expect(query.orderBy).toEqual([{ status: "asc" }, { dueAt: "asc" }, { id: "asc" }]);
      expect(query.select).toEqual({ id: true, reference: true, kind: true, status: true, receivedAt: true, dueAt: true, relatedReference: true });
    }
  });

  it("preserves the document page and eligibility filter in register links, and the register page in document links", async () => {
    const html = renderToStaticMarkup(await RetentionReviewPage({ searchParams: Promise.resolve({ state: "eligible", page: "2", requestsPage: "2" }) }));
    const requestLinks = links(html, "Data request pagination");
    expect(requestLinks.map(url => url.searchParams.get("requestsPage"))).toEqual(["1", "3"]);
    for (const url of requestLinks) {
      expect(url.searchParams.get("state")).toBe("eligible");
      expect(url.searchParams.get("page")).toBe("2");
    }
    const documentLinks = links(html, "Retention pagination");
    expect(documentLinks.map(url => url.searchParams.get("page"))).toEqual(["1", "3"]);
    for (const url of documentLinks) expect(url.searchParams.get("requestsPage")).toBe("2");
    expect(mocks.documents).toHaveBeenCalledWith(expect.objectContaining({ skip: 50, take: 50 }));
  });

  it.each(["0", "-1", "invalid", "9007199254740992"])("normalizes malformed request page %s without affecting the document page", async requestsPage => {
    const html = renderToStaticMarkup(await RetentionReviewPage({ searchParams: Promise.resolve({ page: "2", requestsPage }) }));
    expect(mocks.requests).toHaveBeenCalledWith(expect.objectContaining({ skip: 0, take: 50 }));
    expect(mocks.documents).toHaveBeenCalledWith(expect.objectContaining({ skip: 50, take: 50 }));
    expect(html).toContain("Request page 1 of 3");
  });

  it("clamps an out-of-range request page to the last reachable case", async () => {
    const html = renderToStaticMarkup(await RetentionReviewPage({ searchParams: Promise.resolve({ requestsPage: "999" }) }));
    expect(mocks.requests).toHaveBeenCalledWith(expect.objectContaining({ skip: 100, take: 50 }));
    expect(html).toContain("DSR-SYNTHETIC-101");
    expect(html).toContain("Request page 3 of 3");
    expect(links(html, "Data request pagination")).toHaveLength(1);
  });

  it("renders an empty register without inventing navigation or an error", async () => {
    mocks.count.mockResolvedValue(0);
    mocks.requests.mockResolvedValue([]);
    const html = renderToStaticMarkup(await RetentionReviewPage({ searchParams: Promise.resolve({ requestsPage: "3" }) }));
    expect(html).toContain("No requests logged.");
    expect(html).toContain("Request page 1 of 1 · 0 requests");
    expect(links(html, "Data request pagination")).toEqual([]);
    expect(mocks.log).not.toHaveBeenCalled();
  });

  it("keeps the register page while changing document filters and resets only the document page", async () => {
    const html = renderToStaticMarkup(await RetentionReviewPage({ searchParams: Promise.resolve({ page: "2", requestsPage: "2" }) }));
    const filter = html.match(/<div[^>]*aria-label="Retention eligibility filter"[^>]*>([\s\S]*?)<\/div>/)?.[1] ?? "";
    const urls = [...filter.matchAll(/href="([^"]+)"/g)].map(match => new URL(match[1]!.replaceAll("&amp;", "&"), "https://example.invalid"));
    expect(urls.map(url => url.searchParams.get("state"))).toEqual([null, "eligible", "active"]);
    for (const url of urls) {
      expect(url.searchParams.get("requestsPage")).toBe("2");
      expect(url.searchParams.has("page")).toBe(false);
    }
  });

  it.each(["count", "requests"] as const)("withholds misleading register pagination when %s fails", async failure => {
    mocks[failure].mockRejectedValueOnce(new Error("private query detail"));
    const html = renderToStaticMarkup(await RetentionReviewPage({ searchParams: Promise.resolve({}) }));
    expect(html).toContain("The register is unavailable");
    expect(links(html, "Data request pagination")).toEqual([]);
    expect(html).not.toMatch(/private query detail|No requests logged|Nothing was changed/);
    if (failure === "count") expect(mocks.requests).not.toHaveBeenCalled();
    expect(mocks.log).toHaveBeenCalledWith("retention.data_requests_unavailable", { errorName: "Error" });
  });

  it("denies access before either count or page query", async () => {
    mocks.permission.mockRejectedValueOnce(new Error("Synthetic denied"));
    await expect(RetentionReviewPage({ searchParams: Promise.resolve({ requestsPage: "3" }) })).rejects.toThrow("Synthetic denied");
    expect(mocks.count).not.toHaveBeenCalled();
    expect(mocks.requests).not.toHaveBeenCalled();
    expect(mocks.documents).not.toHaveBeenCalled();
  });
});
