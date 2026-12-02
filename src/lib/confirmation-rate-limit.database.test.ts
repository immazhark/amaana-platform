import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { CONFIRMATION_RATE_LIMIT, confirmationRateLimitKey, enforceConfirmationRateLimit } from "./request-security";

// The ledger lives in PostgreSQL, so the allowance is shared by every app instance and survives restarts.
describe.skipIf(process.env.AMAANA_DATABASE_TESTS !== "true")("confirmation rate limit PostgreSQL", () => {
  beforeAll(() => {
    const url = new URL(process.env.DATABASE_URL!);
    if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || url.pathname !== "/amaana") throw new Error("Rate-limit tests require isolated loopback amaana database");
    vi.stubEnv("DONATION_TOKEN_PEPPER", "synthetic-donation-pepper");
  });
  afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });

  it("never admits more than the allowance under concurrent requests for one order", async () => {
    const order = "order_" + randomUUID().replaceAll("-", "");
    const results = await Promise.all(Array.from({ length: 20 }, () => enforceConfirmationRateLimit(order)));
    const admitted = results.filter(Boolean).length;
    expect(admitted).toBeLessThanOrEqual(CONFIRMATION_RATE_LIMIT);
    expect(admitted).toBeGreaterThan(0);
    const stored = await prisma.donationAttempt.count({ where: { clientHash: confirmationRateLimitKey(order) } });
    expect(stored).toBe(admitted);
    // A later request (another instance, or after restart) sees the persisted count.
    expect(await enforceConfirmationRateLimit(order)).toBe(admitted < CONFIRMATION_RATE_LIMIT);
    await prisma.donationAttempt.deleteMany({ where: { clientHash: confirmationRateLimitKey(order) } });
  });

  it("keeps a different order unaffected", async () => {
    const a = "order_" + randomUUID().replaceAll("-", ""), b = "order_" + randomUUID().replaceAll("-", "");
    for (let i = 0; i < CONFIRMATION_RATE_LIMIT; i++) expect(await enforceConfirmationRateLimit(a)).toBe(true);
    expect(await enforceConfirmationRateLimit(a)).toBe(false);
    expect(await enforceConfirmationRateLimit(b)).toBe(true);
    await prisma.donationAttempt.deleteMany({ where: { clientHash: { in: [confirmationRateLimitKey(a), confirmationRateLimitKey(b)] } } });
  });
});
