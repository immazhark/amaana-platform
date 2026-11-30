import { describe, expect, it } from "vitest";
import { boundedCarouselScrollLeft, resolveCarouselPosition } from "./carousel-position";

const offsets = [0, 367, 734, 1102, 1469, 1836, 2203];
const scrollWidth = 2355;
const clientWidth = 1000;
const max = 1355;
const resolve = (scrollLeft: number, explicitIndex = -1) =>
  resolveCarouselPosition(offsets, scrollLeft, scrollWidth, clientWidth, explicitIndex);

describe("reachable carousel positions", () => {
  it("bounds a navigation target to the physical scroll range", () => {
    expect(boundedCarouselScrollLeft(2203, scrollWidth, clientWidth)).toBe(max);
    expect(boundedCarouselScrollLeft(-10, scrollWidth, clientWidth)).toBe(0);
  });
  it("announces the final card when native scrolling reaches the shared edge", () => {
    expect(resolve(max)).toEqual({ index: 6, retainExplicit: false });
    expect(resolve(max - 1)).toEqual({ index: 6, retainExplicit: false });
  });
  it("retains each explicit selection at the same physical edge", () => {
    for (const index of [4, 5, 6]) {
      expect(resolve(max, index)).toEqual({ index, retainExplicit: true });
    }
  });
  it("drops an explicit selection when a native scroll moves away", () => {
    expect(resolve(0, 6)).toEqual({ index: 0, retainExplicit: false });
  });
  it("keeps normal intermediate offsets and earlier interior ties", () => {
    expect(resolve(734)).toEqual({ index: 2, retainExplicit: false });
    expect(resolveCarouselPosition([0, 200, 400], 100, 1000, 400, -1)).toEqual({ index: 0, retainExplicit: false });
  });
  it("does not infer a last card when the track fits, but preserves explicit choice", () => {
    expect(resolveCarouselPosition([0, 20, 40], 0, 100, 200, -1)).toEqual({ index: 0, retainExplicit: false });
    expect(resolveCarouselPosition([0, 20, 40], 0, 100, 200, 2)).toEqual({ index: 2, retainExplicit: true });
  });
  it("ignores removed nodes and handles an empty track", () => {
    expect(resolveCarouselPosition([0, null, 400], 400, 800, 400, 1)).toEqual({ index: 2, retainExplicit: false });
    expect(resolveCarouselPosition([], 0, 0, 100, -1)).toEqual({ index: 0, retainExplicit: false });
  });
});
