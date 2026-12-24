import { describe, expect, it } from "vitest";
import { unstable_getResponseFromNextConfig } from "next/experimental/testing/server";
import config from "../../next.config";

const origin = "https://amaana-platform-production.up.railway.app";
const get = (url: string) => unstable_getResponseFromNextConfig({ url, nextConfig: config });

describe("Railway origin hostname (AF-R013, AF-R082)", () => {
  it.each(["/admin/login", "/admin", "/about?from=test", "/"])("sends %s on the origin host to the canonical host", async path => {
    const response = await get(`${origin}${path}`);
    expect(response.status).toBe(308);
    expect(response.headers.get("location")).toBe(`https://amaanafoundation.org${path}`);
  });

  it("keeps API paths on the origin host (health checks, jobs)", async () => {
    expect((await get(`${origin}/api/health/ready`)).status).not.toBe(308);
  });

  it.each(["https://amaanafoundation.org/admin/login", "http://127.0.0.1:3000/admin/login", "http://localhost:3000/about"])(
    "never redirects the canonical or local host: %s", async url => {
      expect((await get(url)).status).not.toBe(308);
    },
  );
});
