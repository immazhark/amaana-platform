import { expect, it } from "vitest";
import { parseLiveRailItems } from "./live-rail";
const valid = { id: "appeal-one", kind: "appeal", eyebrow: "Live appeal", title: "Reviewed support", detailsHref: "/appeals/one", supportHref: "/donate/one", detailsCta: "View", supportCta: "Donate" };
it("preserves valid appeal links and defaults the unused optional subtitle", () => {
  expect(parseLiveRailItems({ items: [valid] })).toEqual([{ ...valid, subtitle: "" }]);
});
it("rejects unsupported destinations and incomplete public actions", () => {
  for (const href of ["javascript:alert(1)", "//outside.example", "/\\outside.example", "/bad path", "https://outside.example"]) {
    expect(parseLiveRailItems({ items: [{ ...valid, detailsHref: href }] })).toEqual([]);
    expect(parseLiveRailItems({ items: [{ ...valid, supportHref: href }] })).toEqual([]);
  }
  for (const change of [{ kind: "other" }, { title: " " }, { detailsCta: {} }, { supportCta: "" }]) {
    expect(parseLiveRailItems({ items: [{ ...valid, ...change }] })).toEqual([]);
  }
});
it("does not rotate more than the public endpoint's four valid updates", () => {
  const parsed = parseLiveRailItems({ items: [null, ...Array.from({ length: 6 }, (_, index) => ({ ...valid, id: String(index) }))] });
  expect(parsed.map(item => item.id)).toEqual(["0", "1", "2", "3"]);
});

it("rejects literal control characters in either live action URL", () => {
  for (const code of [...Array.from({ length: 32 }, (_, index) => index), ...Array.from({ length: 33 }, (_, index) => 127 + index)]) {
    for (const key of ["detailsHref", "supportHref"]) {
      expect(parseLiveRailItems({ items: [{ ...valid, [key]: `/appeals/one${String.fromCharCode(code)}` }] })).toEqual([]);
    }
  }
});
it("rejects unpaired surrogate code units in either live action URL", () => {
  for (const code of [0xd800, 0xdbff, 0xdc00, 0xdfff]) {
    for (const key of ["detailsHref", "supportHref"]) {
      expect(parseLiveRailItems({ items: [{ ...valid, [key]: `/appeals/one${String.fromCharCode(code)}` }] })).toEqual([]);
    }
  }
});
it("retains ordinary local destinations, including queries, fragments and valid Unicode", () => {
  const item = { ...valid, detailsHref: "/our-work?topic=taleem#education", supportHref: "/our-work/تعليم-🌱" };
  expect(parseLiveRailItems({ items: [item] })).toEqual([{ ...item, subtitle: "" }]);
});
