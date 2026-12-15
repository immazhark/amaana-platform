import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// AF-R025: multi-line display headings must keep at least the 1.12 leading the base heading rule sets.
// Measured on production (Edge, 320-1280px) before this fix: these component rules overrode it down to 0.95-1.04.
const FLOOR = 1.12;
const targets: [file: string, selector: string][] = [
  ["src/app/appeals.css", ".v2-appeals-empty h3"],
  ["src/app/forms-experience.css", ".v2-donate-guide h2,.v2-assistance-form-layout>aside h2"],
  ["src/app/forms-experience.css", ".v2-form-heading h2"],
  ["src/app/home-showcase.css", ".v3-trust-panel h2"],
  ["src/app/home-documentary.css", ".v3-work-card-body h3"],
  ["src/app/policy-experience.css", ".v2-policy-sections h2"],
  // 15 Dec 2026 production re-measure: appeal card title (1.08) and single programme pathway title (0.96).
  ["src/app/appeal-card.css", ".v2-appeal-card h3"],
  ["src/app/appeals.css", ".v2-appeal-card h3"],
  ["src/app/canonical-content.css", ".canonical-pathways--single article h2"],
];

function leadings(css: string, selector: string) {
  const out: number[] = [];
  const at = (css.split(selector + "{").length - 1);
  let from = 0;
  for (let i = 0; i < at; i++) {
    const start = css.indexOf(selector + "{", from);
    const body = css.slice(start + selector.length + 1, css.indexOf("}", start));
    from = start + 1;
    const lh = body.match(/line-height\s*:\s*([0-9.]+)\s*(?:;|$)/) ?? body.match(/font\s*:[^;]*\/\s*([0-9.]+)\s/);
    if (lh) out.push(Number(lh[1]));
  }
  return out;
}

describe("AF-R025 multi-line heading leading floor", () => {
  it.each(targets)("%s: %s never goes below the floor", (file, selector) => {
    const found = leadings(readFileSync(resolve(process.cwd(), file), "utf8"), selector);
    expect(found.length, `${selector} must declare its leading explicitly`).toBeGreaterThan(0);
    for (const value of found) expect(value).toBeGreaterThanOrEqual(FLOOR);
  });
});
