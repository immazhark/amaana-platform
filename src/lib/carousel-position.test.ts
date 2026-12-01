import { describe, expect, it } from "vitest";
import { resolveCarouselPosition } from "@/components/scroll-carousel";

const offsets = [0, 367, 734, 1102, 1469, 1836, 2203];
const max = 1355;
function resolve(offsets: readonly (number | null)[], scrollLeft: number, max: number, explicitIndex = -1) {
  const slides = offsets.map(offsetLeft => offsetLeft === null ? null : { offsetLeft });
  const explicit = { current: slides[explicitIndex] ?? null };
  const index = resolveCarouselPosition(slides, slides.length, scrollLeft, max, explicit);
  return { index, retainExplicit: explicit.current !== null };
}

describe("reachable carousel positions", () => {
  it("recognizes explicit selections at bounded physical positions", () => {
    expect(resolve(offsets, max, max, 6)).toEqual({ index: 6, retainExplicit: true });
    expect(resolve([-10, 200], 0, max, 0)).toEqual({ index: 0, retainExplicit: true });
  });
  it("announces the final card when native scrolling reaches the shared edge", () => {
    expect(resolve(offsets, max, max)).toEqual({ index: 6, retainExplicit: false });
    expect(resolve(offsets, max - 1, max)).toEqual({ index: 6, retainExplicit: false });
  });
  it("retains each explicit selection at the same physical edge", () => {
    for (const index of [4, 5, 6]) {
      expect(resolve(offsets, max, max, index)).toEqual({ index, retainExplicit: true });
    }
  });
  it("drops an explicit selection when a native scroll moves away", () => {
    expect(resolve(offsets, 0, max, 6)).toEqual({ index: 0, retainExplicit: false });
  });
  it("keeps normal intermediate offsets and earlier interior ties", () => {
    expect(resolve(offsets, 734, max)).toEqual({ index: 2, retainExplicit: false });
    expect(resolve([0, 200, 400], 100, 600)).toEqual({ index: 0, retainExplicit: false });
  });
  it("does not infer a last card when the track fits, but preserves explicit choice", () => {
    expect(resolve([0, 20, 40], 0, 0)).toEqual({ index: 0, retainExplicit: false });
    expect(resolve([0, 20, 40], 0, 0, 2)).toEqual({ index: 2, retainExplicit: true });
  });
  it("ignores removed nodes and handles an empty track", () => {
    expect(resolve([0, null, 400], 400, 400, 1)).toEqual({ index: 2, retainExplicit: false });
    expect(resolve([], 0, 0)).toEqual({ index: 0, retainExplicit: false });
  });
  it("ignores a detached explicit node outside the active slide count", () => {
    const stale = { offsetLeft: 400 };
    const explicit = { current: stale as { offsetLeft: number } | null };
    expect(resolveCarouselPosition([{ offsetLeft: 0 }, { offsetLeft: 200 }, stale], 2, 400, 400, explicit)).toBe(1);
    expect(explicit.current).toBeNull();
  });
});
