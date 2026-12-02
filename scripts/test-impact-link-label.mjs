import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("impact tile accessible action begins with visible Explore impact", () => {
  const source = readFileSync(new URL("../src/app/impact/(overview)/page.tsx", import.meta.url), "utf8");
  // WCAG 2.5.3: the name starts with the visible action and carries the visible cause, outcome and title.
  assert.ok(source.includes('aria-label={`Explore impact: ${[item.cause.title, outcome?.value, outcome?.label, item.title]'));
  assert.ok(source.includes('className="v2-impact-tile-action" aria-hidden="true">Explore impact ↗'));
});

test("impact tile copy keeps whitespace between its parts so the DOM text matches the accessible name", () => {
  const source = readFileSync(new URL("../src/app/impact/(overview)/page.tsx", import.meta.url), "utf8");
  // Adjacent inline elements concatenate in the DOM ("₹95,000raised toward this case"); axe label-content-name-mismatch read that.
  assert.ok(source.includes('<small>{item.cause.title}</small>{" "}{outcome ?'));
  assert.ok(source.includes('</span>{" "}<h3>{item.title}</h3>'));
});
