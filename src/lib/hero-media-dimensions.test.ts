import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Banner photographs are managed media. PublicMedia builds the 384-1280px srcset only when the record carries its
// pixel size, so a query that omits width/height silently serves the full original (0.5-0.7 MB on a phone).
describe("hero media queries select image dimensions", () => {
  for (const file of ["about-media", "get-involved-media", "sponsorship-media"]) {
    it(`${file} selects width and height`, () => {
      const source = readFileSync(new URL(`./${file}.ts`, import.meta.url), "utf8");
      expect(source).toMatch(/\bwidth:\s*true\b/);
      expect(source).toMatch(/\bheight:\s*true\b/);
    });
  }
});
