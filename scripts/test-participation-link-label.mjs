import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = readFileSync(new URL("../src/components/participation-card.tsx", import.meta.url), "utf8");

test("participation card takes its accessible name from visible content, not a custom label", () => {
  // WCAG 2.5.3: the old "action: title" aria-label omitted the visible description and failed axe label-content-name-mismatch
  // on 11 cards. With no aria-label the name is the visible title, description and action.
  assert.doesNotMatch(source, /aria-label=/);
  assert.doesNotMatch(source, /const ariaLabel/);
  assert.ok(source.includes('<span className={styles.action}>{path.action}'));
});

test("participation card still discloses a new tab to assistive technology and isolates the opener", () => {
  assert.ok(source.includes('<span className="sr-only"> (opens in a new tab)</span>'));
  assert.ok(source.includes('rel="noopener noreferrer"'));
});
