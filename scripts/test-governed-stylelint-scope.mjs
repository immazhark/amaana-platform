import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const root = new URL("../", import.meta.url);
const modulePath = "src/components/evidence-pathway.module.css";

test("AF-R066 includes the public evidence-pathway stylesheet in pinned Stylelint governance", () => {
  const manifest = JSON.parse(readFileSync(new URL("package.json", root), "utf8"));
  const command = manifest.scripts?.["stylelint:governed"];
  assert.equal(typeof command, "string");
  assert.match(command, /^stylelint /);
  assert.equal(manifest.devDependencies?.stylelint, "17.16.0");
  const targets = command.trim().split(/\s+/u);
  assert.ok(targets.includes(modulePath), `Stylelint scope omits ${modulePath}`);
});

test("AF-R066 public evidence-pathway styles do not use ungoverned hex literals", () => {
  const css = readFileSync(new URL(modulePath, root), "utf8");
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b/u);
});

test("AF-R066 inherits the existing hex-color and duplicate-selector rules", () => {
  const config = readFileSync(new URL("stylelint.config.mjs", root), "utf8");
  assert.match(config, /"color-no-hex"\s*:\s*true/u);
  assert.match(config, /"no-duplicate-selectors"\s*:\s*true/u);
});

test("AF-R066 includes public-route loading fallback in governed Stylelint targets", () => {
  const manifest = JSON.parse(readFileSync(new URL("package.json", root), "utf8"));
  const targets = manifest.scripts["stylelint:governed"].trim().split(/\s+/u);
  assert.ok(targets.includes("src/components/public-route-loading.module.css"), "Missing governed loading stylesheet");
});

test("AF-R066 public-route loading styles contain no ungoverned hex literals", () => {
  const css = readFileSync(new URL("src/components/public-route-loading.module.css", root), "utf8");
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b/u);
});

for (const target of [
  "src/components/verification-faq.module.css",
  "src/components/mobile-support-bar.module.css",
  "src/app/contact/contact-audit.module.css",
  "src/app/faith-and-reflections/faith-audit.module.css",
  "src/app/get-involved/get-involved-audit.module.css",
  "src/components/approval-check-answers.module.css",
  "src/components/body-card.module.css",
  "src/components/fund-giving/fund-giving.module.css",
  "src/components/fund-ledger/public-fund-ledger.module.css",
  "src/components/home-highlights.module.css",
  "src/components/initiative-banner.module.css",
  "src/components/islamic-companion-panel.module.css",
  "src/components/participation-card.module.css",
  "src/components/reviewed-medical-appeal.module.css",
  "src/components/taleem-fees.module.css",
]) {
  test(`AF-R066 governs public support stylesheet ${target}`, () => {
    const manifest = JSON.parse(readFileSync(new URL("package.json", root), "utf8"));
    const command = manifest.scripts?.["stylelint:governed"];
    assert.equal(typeof command, "string");
    assert.match(command, /^stylelint /u);
    assert.ok(command.trim().split(/\s+/u).includes(target), `Stylelint scope omits ${target}`);
  });

  test(`AF-R066 ${target} has no ungoverned hex literals`, () => {
    const css = readFileSync(new URL(target, root), "utf8");
    assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b/u);
  });
}
