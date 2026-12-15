import { describe, expect, it } from "vitest";
import { pgPoolConfig } from "./prisma";

describe("pgPoolConfig (Prisma 6 pool parity)", () => {
  it("keeps the 5 s connect timeout and uses connection_limit as the pool size", () => {
    expect(pgPoolConfig("postgresql://u:p@db:5432/app?connection_limit=7&pool_timeout=20")).toMatchObject({ connectionTimeoutMillis: 5_000, max: 7 });
  });
  it("leaves the pg default pool size when the limit is absent or invalid", () => {
    for (const url of ["postgresql://u:p@db/app", "postgresql://u:p@db/app?connection_limit=0", "postgresql://u:p@db/app?connection_limit=x", undefined, "not a url"]) {
      expect(pgPoolConfig(url)).not.toHaveProperty("max");
    }
  });
});
