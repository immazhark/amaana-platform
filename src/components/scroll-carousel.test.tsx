import { createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const updates = vi.hoisted(() => [] as unknown[]);
vi.mock("react", async original => ({
  ...await original<typeof import("react")>(),
  useRef: (initial: unknown) => ({ current: initial }),
  useState: (initial: unknown) => [
    typeof initial === "function" ? initial() : initial,
    (value: unknown) => { updates.push(value); },
  ],
  useEffect: vi.fn(),
  useCallback: <T,>(callback: T) => callback,
  useId: () => ":fixture:",
}));
import { ScrollCarousel } from "./scroll-carousel";

type FixtureProps = {
  children?: ReactNode;
  ref?: { current: unknown } | ((node: unknown) => void) | null;
  onScroll?: () => void;
  onClick?: () => void;
  "aria-label"?: string;
  "aria-roledescription"?: string;
};
function descendants(node: ReactNode): ReactElement<FixtureProps>[] {
  if (Array.isArray(node)) return node.flatMap(descendants);
  if (!isValidElement<FixtureProps>(node)) return [];
  return [node, ...descendants(node.props.children)];
}

function fixture(count: number, initialPosition: number, missing: number[] = []) {
  let position = initialPosition;
  const readPosition = vi.fn(() => position);
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    frames.push(callback);
    return frames.length;
  });
  const tree = ScrollCarousel({ label: "Synthetic slides", mode: "hero", children: Array.from({ length: count }, (_, index) => createElement("span", { key: index }, `Slide ${index + 1}`)) });
  const elements = descendants(tree);
  const viewport = elements.find(node => node.props.onScroll);
  const ref = viewport?.props.ref;
  if (!viewport?.props.onScroll || !ref || typeof ref !== "object") throw new Error("Missing carousel viewport");
  const onScroll = viewport.props.onScroll;
  ref.current = {
    get scrollLeft() { return readPosition(); },
    scrollWidth: count * 100 + 320,
    clientWidth: 320,
    scrollTo: vi.fn(),
  };
  const slides = elements.filter(node => node.props["aria-roledescription"] === "slide");
  expect(slides).toHaveLength(count);
  slides.forEach((node, index) => {
    if (typeof node.props.ref !== "function") throw new Error("Missing slide reference");
    node.props.ref(missing.includes(index) ? null : { offsetLeft: index * 100 });
  });
  const next = elements.find(node => node.props["aria-label"] === "Next slide")?.props.onClick;
  if (!next) throw new Error("Missing next control");
  return {
    readPosition,
    next,
    setPosition(value: number) { position = value; },
    flushScroll() {
      onScroll();
      onScroll();
      expect(frames).toHaveLength(1);
      const frame = frames.shift();
      if (!frame) throw new Error("Missing scroll frame");
      frame(0);
    },
  };
}

afterEach(() => { updates.length = 0; vi.unstubAllGlobals(); });

describe("carousel scroll selection", () => {
  it.each([
    { count: 7, position: 220, missing: [], selected: 2 },
    { count: 20, position: 1450, missing: [], selected: 14 },
    { count: 7, position: 250, missing: [2], selected: 3 },
    { count: 7, position: 150, missing: [], selected: 1 },
  ])("uses one position snapshot and selects $selected for $count slides", ({ count, position, missing, selected }) => {
    const carousel = fixture(count, position, missing);
    carousel.flushScroll();
    expect(updates).toEqual([selected]);
    expect(carousel.readPosition).toHaveBeenCalledTimes(1);
  });

  it("preserves pending navigation until its position is reached", () => {
    const carousel = fixture(7, 0);
    carousel.next();
    expect(updates).toEqual([1]);
    updates.length = 0;
    carousel.readPosition.mockClear();
    carousel.flushScroll();
    expect(updates).toEqual([]);
    expect(carousel.readPosition).toHaveBeenCalledTimes(1);
    carousel.setPosition(101);
    carousel.readPosition.mockClear();
    carousel.flushScroll();
    expect(updates).toEqual([1]);
    expect(carousel.readPosition).toHaveBeenCalledTimes(1);
  });
});
