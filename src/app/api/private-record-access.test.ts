import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hashTrackingToken } from "@/lib/assistance";
import { hashReceiptToken } from "@/lib/donations";

const mocks = vi.hoisted(() => ({ donation: vi.fn(), assistance: vi.fn(), allowTracking: vi.fn(), allowReceipt: vi.fn(), batch: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    donation: { findUnique: mocks.donation },
    distributionBatch: { findMany: mocks.batch },
    assistanceRequest: { findUnique: mocks.assistance },
  },
}));

// Exercise real origin/token/privacy logic; quota transactions have a dedicated suite.
vi.mock("@/lib/request-security", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/request-security")>(),
  enforceTrackingRateLimit: mocks.allowTracking,
  enforceAcknowledgementRateLimit: mocks.allowReceipt,
}));

import { POST as acknowledgement } from "./donations/acknowledgement/route";
import { POST as tracking } from "./assistance/status/route";

const origin = "https://amaanafoundation.org";
const token = "synthetic-private-record-token-20261012";
const reference = "AF-PRIVATE-TEST-20261012";
const date = new Date("2026-10-11T00:00:00Z");

beforeEach(() => {
  vi.resetAllMocks();
  mocks.allowTracking.mockResolvedValue(true);
  mocks.allowReceipt.mockResolvedValue(true);
  mocks.batch.mockResolvedValue([]);
  vi.stubEnv("NEXT_PUBLIC_APP_URL", origin);
  vi.stubEnv("DONATION_TOKEN_PEPPER", "synthetic-donation-pepper");
  vi.stubEnv("ASSISTANCE_TOKEN_PEPPER", "synthetic-assistance-pepper");
});
afterEach(() => vi.unstubAllEnvs());

function expectPrivate(response: Response) {
  expect(response.headers.get("cache-control")).toMatch(/no-store.*private/i);
  expect(response.headers.get("referrer-policy")).toBe("no-referrer");
  expect(response.headers.get("x-robots-tag")).toMatch(/noindex.*nofollow.*noarchive/i);
}

const endpoints = [
  {
    name: "donation acknowledgement",
    path: "/api/donations/acknowledgement",
    post: acknowledgement,
    lookup: mocks.donation,
    hashField: "receiptTokenHash",
    denialStatus: 404,
    record: () => ({
      receiptTokenHash: hashReceiptToken(token),
      status: "CAPTURED", amount: { toNumber: () => 100 },
      refundedAmount: { toNumber: () => 0 },
      feeContributionAmount: { toNumber: () => 0 },
      receiptNumber: "ACK-PRIVATE-TEST", referenceNumber: reference,
      donorName: "Synthetic Donor", givingIntent: "GENERAL", capturedAt: date,
      refundedAt: null, createdAt: date, providerPaymentId: "pay_synthetic",
      appeal: { title: "Synthetic Appeal", slug: "synthetic-appeal" },
      donorEmail: "private@example.invalid", internalNotes: "private internal note",
    }),
  },
  {
    name: "assistance tracking",
    path: "/api/assistance/status",
    post: tracking,
    lookup: mocks.assistance,
    hashField: "trackingTokenHash",
    denialStatus: 200,
    record: () => ({
      trackingTokenHash: hashTrackingToken(token), status: "UNDER_VERIFICATION",
      createdAt: date, updatedAt: date,
      applicantName: "Synthetic Applicant", internalNotes: "private internal note",
    }),
  },
] as const;

for (const endpoint of endpoints) {
  describe(endpoint.name + " actual privacy boundaries", () => {
    function request(body = JSON.stringify({ reference, token }), requestOrigin: string | null = origin) {
      const headers = new Headers({ "Content-Type": "application/json" });
      if (requestOrigin !== null) headers.set("Origin", requestOrigin);
      return new Request(origin + endpoint.path, { method: "POST", headers, body });
    }

    it("returns only the approved fields for matching credentials", async () => {
      endpoint.lookup.mockResolvedValue(endpoint.record());
      const response = await endpoint.post(request());
      expect(response.status).toBe(200);
      expectPrivate(response);
      const body = await response.json();
      expect(body.found).toBe(true);
      if (endpoint.name === "assistance tracking") {
        expect(body).toEqual({ found: true, status: "UNDER_VERIFICATION", createdAt: date.toISOString(), updatedAt: date.toISOString() });
      } else {
        expect(Object.keys(body).sort()).toEqual(["donation", "found", "presentation"]);
        expect(Object.keys(body.donation).sort()).toEqual([
          "amount", "appeal", "batch", "campaign", "donorName", "feeContributionAmount", "givingIntent", "providerPaymentId",
          "receiptNumber", "recordDate", "referenceNumber", "refundedAmount", "sponsorship",
        ]);
        expect(body.donation.referenceNumber).toBe(reference);
        expect(body.donation.batch).toBeNull();
        expect(mocks.batch).not.toHaveBeenCalled();
      }
      expect(endpoint.lookup).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ where: { referenceNumber: reference } }));
      expect(mocks.donation.mock.calls.length + mocks.assistance.mock.calls.length).toBe(1);
    });

    it.each(["https://foreign.example", "null", null])("rejects origin %s before lookup", async requestOrigin => {
      endpoint.lookup.mockResolvedValue(endpoint.record());
      const response = await endpoint.post(request(undefined, requestOrigin));
      expect(response.status).toBe(403);
      expectPrivate(response);
      await expect(response.json()).resolves.toEqual({ found: false });
      expect(endpoint.lookup).not.toHaveBeenCalled();
    });

    it.each(["wrong token", "missing record", "corrupt persisted hash"])("reveals no private fields for %s", async scenario => {
      const record = endpoint.record();
      endpoint.lookup.mockResolvedValue(scenario === "missing record" ? null : {
        ...record,
        ...(scenario === "corrupt persisted hash" ? { [endpoint.hashField]: "short" } : {}),
      });
      const response = await endpoint.post(request(JSON.stringify({
        reference, token: scenario === "wrong token" ? "different-private-token-20261012" : token,
      })));
      expect(response.status).toBe(endpoint.denialStatus);
      expectPrivate(response);
      await expect(response.json()).resolves.toEqual({ found: false });
    });

    it("rejects schema-invalid JSON before lookup", async () => {
      const response = await endpoint.post(request(JSON.stringify({ reference, token: "short" })));
      expect(response.status).toBe(endpoint.denialStatus);
      expectPrivate(response);
      await expect(response.json()).resolves.toEqual({ found: false });
      expect(endpoint.lookup).not.toHaveBeenCalled();
    });

    it("rejects malformed JSON before lookup", async () => {
      const response = await endpoint.post(request("{"));
      expect(response.status).toBe(endpoint.denialStatus);
      expectPrivate(response);
      await expect(response.json()).resolves.toEqual({ found: false });
      expect(endpoint.lookup).not.toHaveBeenCalled();
    });

    it("enforces actual streamed bytes without a declared content length", async () => {
      const input = request(JSON.stringify({ reference, token, padding: "x".repeat(8192) }));
      expect(input.headers.has("content-length")).toBe(false);
      const response = await endpoint.post(input);
      expect(response.status).toBe(413);
      expectPrivate(response);
      await expect(response.json()).resolves.toEqual({ found: false });
      expect(endpoint.lookup).not.toHaveBeenCalled();
    });
  });
}


describe("acknowledgement distribution batch privacy contract", () => {
  const fundId = "synthetic-fund-id";
  const record = () => ({
    ...endpoints[0].record(), fundId,
    appeal: null, fund: { name: "Synthetic Fund", slug: "synthetic-fund" },
  });
  function request(receiptToken = token) {
    return new Request(origin + endpoints[0].path, {
      method: "POST", headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify({ reference, token: receiptToken }),
    });
  }

  it("projects only the approved public batch fields after checking the donor credentials", async () => {
    mocks.donation.mockResolvedValue(record());
    // Poison extras prove that the response does not spread the database record.
    mocks.batch.mockResolvedValue([{
      label: "Synthetic approved distribution", stage: "ALLOCATED",
      id: "private-batch-id", createdById: "private-operator-id",
      internalNotes: "private distribution note", beneficiaryName: "private beneficiary",
    }]);
    const response = await acknowledgement(request());
    expect(response.status).toBe(200);
    expectPrivate(response);
    const body = await response.json();
    expect(body.donation.batch).toEqual({
      label: "Synthetic approved distribution", stage: "ALLOCATED",
      stageLabel: "Allocated to the next distribution",
    });
    expect(mocks.batch).toHaveBeenCalledExactlyOnceWith({
      where: {
        fundId, publishedAt: { not: null }, withdrawnAt: null,
        windowStart: { lte: date }, windowEnd: { gt: date },
      },
      take: 2, select: { label: true, stage: true },
    });
    const serialized = JSON.stringify(body);
    for (const value of ["private-batch-id", "private-operator-id", "private distribution note", "private beneficiary", "private@example.invalid"]) {
      expect(serialized).not.toContain(value);
    }
  });

  it("does not query batch data for another donor's token", async () => {
    mocks.donation.mockResolvedValue(record());
    const response = await acknowledgement(request("another-private-token-synthetic"));
    expect(response.status).toBe(404);
    expectPrivate(response);
    await expect(response.json()).resolves.toEqual({ found: false });
    expect(mocks.batch).not.toHaveBeenCalled();
  });

  it.each(["CREATED", "AUTHORIZED", "FAILED", "REFUNDED"])("does not query a batch for a %s donation", async status => {
    mocks.donation.mockResolvedValue({ ...record(), status });
    const response = await acknowledgement(request());
    expect(response.status).toBe(200);
    expect((await response.json()).donation.batch).toBeNull();
    expect(mocks.batch).not.toHaveBeenCalled();
  });

  it("returns null when no published, unwithdrawn matching batch exists", async () => {
    mocks.donation.mockResolvedValue(record());
    const response = await acknowledgement(request());
    expect(response.status).toBe(200);
    expect((await response.json()).donation.batch).toBeNull();
    expect(mocks.batch).toHaveBeenCalledOnce();
  });

  it.each([false, true])("suppresses overlapping batch statuses without hiding the acknowledgement (reverse=%s)", async reverse => {
    mocks.donation.mockResolvedValue(record());
    const batches = [
      { label: "Synthetic batch A", stage: "ALLOCATED" },
      { label: "Synthetic batch B", stage: "CLOSED" },
    ];
    mocks.batch.mockResolvedValue(reverse ? batches.reverse() : batches);
    const response = await acknowledgement(request());
    expect(response.status).toBe(200);
    expectPrivate(response);
    const body = await response.json();
    expect(body.donation.referenceNumber).toBe(reference);
    expect(body.donation.batch).toBeNull();
  });

  it("keeps a batch lookup outage private and retryable", async () => {
    mocks.donation.mockResolvedValue(record());
    mocks.batch.mockRejectedValue(new Error("private database details"));
    const response = await acknowledgement(request());
    expect(response.status).toBe(503);
    expectPrivate(response);
    expect(response.headers.get("retry-after")).toBe("60");
    await expect(response.json()).resolves.toEqual({ found: false });
  });
});
