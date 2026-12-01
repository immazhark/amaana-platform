import { describe, expect, it, vi } from "vitest";
import { buildNoncePolicy, parseTrialMode, pathInTrialScope } from "./csp-nonce-trial";

const BASELINE = "default-src 'self'; script-src 'self' 'unsafe-inline'; script-src-attr 'none'; img-src 'self'";

describe("csp nonce trial", () => {
  it("is off unless explicitly enabled", () => {
    expect(parseTrialMode(undefined)).toBe("off");
    expect(parseTrialMode("true")).toBe("off");
    expect(parseTrialMode("enforce")).toBe("enforce");
  });
  it("replaces only script-src and drops unsafe-inline", () => {
    const policy = buildNoncePolicy("abc", BASELINE, { strictDynamic: true });
    expect(policy).toBe("default-src 'self'; script-src 'self' 'nonce-abc' 'strict-dynamic' https://checkout.razorpay.com; script-src-attr 'none'; img-src 'self'");
    expect(policy).not.toContain("unsafe-inline");
  });
  it("scopes by path prefix", () => {
    expect(pathInTrialScope("/donate/x", "/donate,/give")).toBe(true);
    expect(pathInTrialScope("/donations", "/donate")).toBe(false);
    expect(pathInTrialScope("/anything", undefined)).toBe(true);
  });
  it("supports exact entries and exclusions so static children stay outside the scope", () => {
    const scope = "/request-assistance,!/request-assistance/received,!/request-assistance/status,/admin,!/admin/forbidden";
    expect(pathInTrialScope("/request-assistance", scope)).toBe(true);
    expect(pathInTrialScope("/request-assistance/received", scope)).toBe(false);
    expect(pathInTrialScope("/admin/login", scope)).toBe(true);
    expect(pathInTrialScope("/admin/forbidden", scope)).toBe(false);
    expect(pathInTrialScope("/contact", scope)).toBe(false);
    expect(pathInTrialScope("/contact", "!/x")).toBe(false);
  });
  it("proxy baseline matches the production header outside script-src", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://amaanafoundation.org");
    vi.resetModules();
    const nextConfig = (await import("../../next.config")).default;
    const rules = await nextConfig.headers!();
    const csp = rules.find(rule => rule.source === "/(.*)")!.headers.find(h => h.key === "Content-Security-Policy")!.value as string;
    const proxySource = (await import("node:fs")).readFileSync(new URL("../proxy.ts", import.meta.url), "utf8");
    const baseline = /const BASELINE = "([^"]+)"/.exec(proxySource)![1] as string;
    const strip = (value: string) => value.split(";").map(p => p.trim()).filter(p => p && !/^script-src(\s|$)/.test(p) && p !== "upgrade-insecure-requests").sort();
    expect(strip(baseline)).toEqual(strip(String(csp)));
  });
});
