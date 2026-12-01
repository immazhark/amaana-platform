import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";

const harness = vi.hoisted(() => ({
  values: [] as unknown[],
  effects: [] as Array<() => void | (() => void)>,
  setters: [] as ReturnType<typeof vi.fn>[],
  index: 0,
  refIndex: 0,
  refs: [] as Array<{ current: unknown }>,
}));
vi.mock("react", async original => ({
  ...await original<typeof import("react")>(),
  useState: (initial: unknown) => {
    const index = harness.index++;
    const setter = vi.fn();
    harness.setters[index] = setter;
    return [index in harness.values ? harness.values[index] : initial, setter];
  },
  useRef: (current: unknown) => harness.refs[harness.refIndex++] ?? (harness.refs[harness.refIndex - 1] = { current }),
  useEffect: (effect: () => void | (() => void)) => harness.effects.push(effect),
  useCallback: (callback: unknown) => callback,
}));
import { IslamicCompanion } from "./islamic-companion";

afterEach(() => { vi.unstubAllGlobals(); });

function fixture({ rerender = false, now = null as Date | null } = {}) {
  harness.index = 0;
  harness.refIndex = 0;
  if (!rerender) harness.refs = [];
  harness.effects.length = 0;
  harness.setters.length = 0;
  // Preserve component hook order: panel, clock, moon.
  harness.values = [null, now, null];
  const interval = vi.fn(() => 1);
  const clearInterval = vi.fn();
  const documentEvents = { hidden: false, addEventListener: vi.fn(), removeEventListener: vi.fn() };
  vi.stubGlobal("window", { setInterval: interval, clearInterval });
  vi.stubGlobal("document", documentEvents);
  const tree = IslamicCompanion();
  type ButtonProps = { children?: unknown; onClick?: (event: { detail: number }) => void; "aria-label"?: string };
  const buttons: ReactElement<ButtonProps>[] = [];
  const elements: ReactElement<Record<string, unknown>>[] = [];
  const visit = (node: unknown) => {
    if (Array.isArray(node)) { node.forEach(visit); return; }
    if (!node || typeof node !== "object" || !("props" in node)) return;
    const element = node as ReactElement<ButtonProps>;
    elements.push(element as ReactElement<Record<string, unknown>>);
    if (element.type === "button") buttons.push(element);
    visit(element.props.children);
  };
  visit(tree);
  return { interval, clearInterval, buttons, elements, documentEvents, clockEffect: harness.effects[0] };
}

describe("visibility-aware site-wide clock", () => {
  it("skips hidden-tab React clock updates, then refreshes on return", () => {
    const live = fixture();
    const stopClock = live.clockEffect?.();
    expect(stopClock).toBeTypeOf("function");
    const setNow = harness.setters[1];
    expect(setNow).toHaveBeenCalledTimes(1);
    const tick = (live.interval.mock.calls as unknown as [() => void, number][]).find(([, delay]) => delay === 30_000)?.[0];
    expect(tick).toBeTypeOf("function");
    live.documentEvents.hidden = true;
    tick?.();
    expect(setNow).toHaveBeenCalledTimes(1);
    live.documentEvents.hidden = false;
    const visibility = (live.documentEvents.addEventListener.mock.calls as unknown as [string, () => void][]).find(([name]) => name === "visibilitychange")?.[1];
    visibility?.();
    expect(setNow).toHaveBeenCalledTimes(2);
    stopClock?.();
  });

  it("keeps Date state identity within a minute and refreshes across minute and midnight boundaries", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-10-26T10:00:05Z"));
      const live = fixture();
      const cleanup = live.clockEffect?.();
      const setNow = harness.setters[1];
      type Updater = (previous: Date | null) => Date;
      const initial = setNow?.mock.calls[0]?.[0] as Updater | undefined;
      expect(initial).toBeTypeOf("function");
      const first = initial?.(null);
      expect(first?.toISOString()).toBe("2026-10-26T10:00:05.000Z");
      const tick = (live.interval.mock.calls as unknown as [() => void, number][])
        .find(([, delay]) => delay === 30_000)?.[0];
      vi.setSystemTime(new Date("2026-10-26T10:00:35Z"));
      tick?.();
      const sameMinute = setNow?.mock.calls[1]?.[0] as Updater | undefined;
      expect(sameMinute?.(first ?? null)).toBe(first);
      vi.setSystemTime(new Date("2026-10-26T10:01:05Z"));
      tick?.();
      const nextMinute = setNow?.mock.calls[2]?.[0] as Updater | undefined;
      const changed = nextMinute?.(first ?? null);
      expect(changed).not.toBe(first);
      expect(changed?.toISOString()).toBe("2026-10-26T10:01:05.000Z");
      // Asia/Kolkata midnight is 18:30 UTC; this exercises the visible date rollover.
      vi.setSystemTime(new Date("2026-10-26T18:29:55Z"));
      tick?.();
      const beforeMidnight = (setNow?.mock.calls[3]?.[0] as Updater)(changed ?? null);
      vi.setSystemTime(new Date("2026-10-26T18:30:05Z"));
      tick?.();
      const afterMidnight = (setNow?.mock.calls[4]?.[0] as Updater)(beforeMidnight);
      expect(afterMidnight).not.toBe(beforeMidnight);
      expect(afterMidnight.toISOString()).toBe("2026-10-26T18:30:05.000Z");
      cleanup?.();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("site-wide clock calculation cost", () => {
  it("formats Hyderabad civil time only once for a reminder render", () => {
    const original = Intl.DateTimeFormat.prototype.formatToParts;
    let gregorianFormats = 0;
    Intl.DateTimeFormat.prototype.formatToParts = function (...args) {
      if (this.resolvedOptions().calendar === "gregory") gregorianFormats += 1;
      return original.apply(this, args);
    };
    try {
      // Friday has no fallback voluntary-fast calendar work.
      const live = fixture({ now: new Date("2026-10-23T07:00:00Z") });
      expect(gregorianFormats).toBe(1);
      const reminder = live.elements.find(element => element.props.className === "amaana-reminder-content");
      expect(reminder).toBeDefined();
    } finally {
      Intl.DateTimeFormat.prototype.formatToParts = original;
    }
  });
});

