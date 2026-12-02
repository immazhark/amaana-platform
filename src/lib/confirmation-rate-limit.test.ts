import { Prisma } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ count: vi.fn(), create: vi.fn(), transaction: vi.fn(), log: vi.fn() }));
vi.mock("./prisma", () => ({ prisma: { $transaction: mocks.transaction } }));
vi.mock("./server-log", () => ({ logServerError: mocks.log }));
import { CONFIRMATION_RATE_LIMIT, CONFIRMATION_RATE_WINDOW_MS, confirmationRateLimitKey, enforceConfirmationRateLimit } from "./request-security";

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("DONATION_TOKEN_PEPPER", "synthetic-donation-pepper");
  mocks.transaction.mockImplementation(op => op({ donationAttempt: { count: mocks.count, create: mocks.create } }));
});
afterEach(() => vi.unstubAllEnvs());

describe("per-payment confirmation allowance", () => {
  it("admits the sixth confirmation of one order and denies the seventh without writing a slot", async () => {
    expect(CONFIRMATION_RATE_LIMIT).toBe(6);
    mocks.count.mockResolvedValueOnce(5).mockResolvedValueOnce(6);
    expect(await enforceConfirmationRateLimit("order_A")).toBe(true);
    expect(await enforceConfirmationRateLimit("order_A")).toBe(false);
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });

  it("counts only a ten-minute window", async () => {
    mocks.count.mockResolvedValue(0);
    const before = Date.now();
    await enforceConfirmationRateLimit("order_A");
    const since = mocks.count.mock.calls[0]![0].where.createdAt.gte as Date;
    expect(before - since.getTime()).toBeGreaterThanOrEqual(CONFIRMATION_RATE_WINDOW_MS - 50);
    expect(before - since.getTime()).toBeLessThan(CONFIRMATION_RATE_WINDOW_MS + 5_000);
  });

  it("is keyed by order, never by client address or other workflows", () => {
    const key = confirmationRateLimitKey("order_A");
    expect(key).toMatch(/^[a-f0-9]{64}$/);
    expect(key).not.toContain("order_A");
    expect(confirmationRateLimitKey("order_B")).not.toBe(key);
    vi.stubEnv("DONATION_TOKEN_PEPPER", "rotated");
    expect(confirmationRateLimitKey("order_A")).not.toBe(key);
  });

  it("fails closed on serialization contention but open when the limiter store is down", async () => {
    mocks.transaction.mockRejectedValue(new Prisma.PrismaClientKnownRequestError("conflict", { code: "P2034", clientVersion: "x" }));
    expect(await enforceConfirmationRateLimit("order_A")).toBe(false);
    mocks.transaction.mockRejectedValue(new Error("connection refused"));
    expect(await enforceConfirmationRateLimit("order_A")).toBe(true);
    expect(mocks.log).toHaveBeenCalledWith("donation.confirmation_ratelimit_unavailable");
  });

  it("fails open, logged and without throwing, when only the slot write fails after a successful count", async () => {
    mocks.count.mockResolvedValue(0);
    mocks.create.mockRejectedValue(new Error("ledger write failed"));
    await expect(enforceConfirmationRateLimit("order_A")).resolves.toBe(true);
    expect(mocks.log).toHaveBeenCalledWith("donation.confirmation_ratelimit_unavailable");
    // The log carries a fixed event name only: no order id, key or error text.
    expect(JSON.stringify(mocks.log.mock.calls)).not.toMatch(/order_A|ledger write failed/);
  });
});
