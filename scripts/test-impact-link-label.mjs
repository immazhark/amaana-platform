import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("impact tile takes its accessible name from its visible content, not a custom label", () => {
  const source = readFileSync(new URL("../src/app/impact/(overview)/page.tsx", import.meta.url), "utf8");
  // WCAG 2.5.3: a custom aria-label that differs from the visible text failed axe label-content-name-mismatch on every tile
  // (13 on /impact). The index and the "Explore impact" glyph action are aria-hidden, so the name is the cause, outcome and title.
  const tile = source.slice(source.indexOf("<Link href={`/our-work/${item.slug}`} className={`v2-impact-tile"));
  assert.ok(tile.length > 0);
  assert.doesNotMatch(tile.slice(0, tile.indexOf(">")), /aria-label/);
  assert.ok(source.includes('className="v2-impact-tile-action" aria-hidden="true">Explore impact ↗'));
});

test("impact tile copy keeps whitespace between its parts so the DOM text matches the accessible name", () => {
  const source = readFileSync(new URL("../src/app/impact/(overview)/page.tsx", import.meta.url), "utf8");
  // Adjacent inline elements concatenate in the DOM ("₹95,000raised toward this case"); axe label-content-name-mismatch read that.
  assert.ok(source.includes('<small>{item.cause.title}</small>{" "}{outcome ?'));
  assert.ok(source.includes('</span>{" "}<h3>{item.title}</h3>'));
});
