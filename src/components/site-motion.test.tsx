import { afterEach, describe, expect, it, vi } from "vitest";

const effects = vi.hoisted(() => [] as Array<() => void | (() => void)>);
vi.mock("react", () => ({ useEffect: (effect: () => void | (() => void)) => effects.push(effect) }));
vi.mock("next/navigation", () => ({ usePathname: () => "/about" }));
vi.mock("./site-scroll", () => ({ useSiteScroll: vi.fn() }));
import { SiteMotion } from "./site-motion";

afterEach(() => { effects.length = 0; vi.unstubAllGlobals(); });

function fixture(reducedMotion = false) {
  const listeners = new Map<string, EventListener>();
  class Control {
    disabled = false;
    isConnected = true;
    style = { translate: "", scale: "", opacity: "" };
    animate = vi.fn((frames: Keyframe[], options: KeyframeAnimationOptions) => ({ frames, options, cancel: vi.fn(), finished: new Promise<void>(() => {}) }));
    closest() { return this; }
    matches(selector: string) { return selector.includes(":disabled") && this.disabled; }
    contains() { return false; }
  }
  class Pointer extends Event {
    constructor(
      type: string,
      readonly button: number,
      readonly pointerType = "mouse",
      readonly pointerId = 1,
    ) { super(type); }
  }
  type KeyOptions = { composing?: boolean; ctrl?: boolean; alt?: boolean; meta?: boolean; handled?: boolean };
  class Keyboard extends Event {
    readonly repeat = false;
    readonly isComposing: boolean;
    readonly ctrlKey: boolean;
    readonly altKey: boolean;
    readonly metaKey: boolean;
    constructor(type: string, readonly key: string, options: KeyOptions = {}) {
      super(type, { cancelable: true });
      this.isComposing = options.composing ?? false;
      this.ctrlKey = options.ctrl ?? false;
      this.altKey = options.alt ?? false;
      this.metaKey = options.meta ?? false;
      if (options.handled) this.preventDefault();
    }
  }
  vi.stubGlobal("Element", Control);
  vi.stubGlobal("HTMLElement", Control);
  vi.stubGlobal("Node", Control);
  vi.stubGlobal("PointerEvent", Pointer);
  vi.stubGlobal("KeyboardEvent", Keyboard);
  vi.stubGlobal("IntersectionObserver", class { disconnect() {} observe() {} });
  vi.stubGlobal("getComputedStyle", () => ({ translate: "none", scale: "none" }));
  const windowEvents = Object.assign(new EventTarget(), { matchMedia: () => ({ matches: reducedMotion, addEventListener() {}, removeEventListener() {} }) });
  vi.stubGlobal("window", windowEvents);
  const documentEvents = {
    hidden: false,
    getElementById: () => null,
    addEventListener: (name: string, handler: EventListener) => listeners.set(name, handler),
    removeEventListener: (name: string) => listeners.delete(name),
  };
  vi.stubGlobal("document", documentEvents);
  SiteMotion();
  const effect = effects[0];
  if (!effect) throw new Error("Expected site motion effect");
  const cleanup = effect();
  const control = new Control();
  const otherControl = new Control();
  return {
    control,
    otherControl,
    leave(type: "focusout" | "pointerout") {
      const event = type === "pointerout" ? new Pointer(type, -1) : new Event(type);
      Object.defineProperty(event, "target", { value: control });
      listeners.get(type)!(event);
    },
    blur() { windowEvents.dispatchEvent(new Event("blur")); },
    visibility(hidden: boolean) {
      documentEvents.hidden = hidden;
      listeners.get("visibilitychange")?.(new Event("visibilitychange"));
    },
    send(type: string, button: number, pointerType = "mouse", inside = true, pointerId = 1, other = false) {
      const event = new Pointer(type, button, pointerType, pointerId);
      Object.defineProperty(event, "target", { value: inside ? (other ? otherControl : control) : new EventTarget() });
      listeners.get(type)!(event);
    },
    key(type: string, key: string, options: KeyOptions = {}) {
      const event = new Keyboard(type, key, options);
      Object.defineProperty(event, "target", { value: control });
      listeners.get(type)!(event);
    },
    cleanup,
  };
}

describe("site motion press recovery", () => {
  it("cancels only its animation and preserves inline styles, including later component changes", () => {
    const motion = fixture();
    motion.control.style = { translate: "4px 7px", scale: "1.1", opacity: "0.7" };
    motion.send("pointerdown", 0);
    const active = motion.control.animate.mock.results[0]?.value;
    motion.control.style.opacity = "0.6";
    motion.blur();
    expect(active.cancel).toHaveBeenCalledOnce();
    expect(motion.control.style).toEqual({ translate: "4px 7px", scale: "1.1", opacity: "0.6" });
    motion.cleanup?.();
    expect(motion.control.style).toEqual({ translate: "4px 7px", scale: "1.1", opacity: "0.6" });
  });

  it("does not clear another component's inline styles on an unanimated reduced-motion action", () => {
    const motion = fixture(true);
    motion.control.style = { translate: "2px", scale: "0.9", opacity: "0.8" };
    motion.send("pointerdown", 0);
    expect(motion.control.animate).not.toHaveBeenCalled();
    expect(motion.control.style).toEqual({ translate: "2px", scale: "0.9", opacity: "0.8" });
    motion.cleanup?.();
  });

  it.each(["focusout", "pointerout"] as const)("settles a disabled action on %s without waiting for release", type => {
    const motion = fixture();
    motion.send("pointerdown", 0);
    motion.control.disabled = true;
    motion.leave(type);
    expect(motion.control.animate).toHaveBeenCalledTimes(2);
    expect(motion.control.animate.mock.calls.at(-1)?.[0]).toEqual(expect.arrayContaining([expect.objectContaining({ scale: "1" })]));
    motion.cleanup?.();
  });

  it("clears a pressed animation when the window loses focus and accepts a later press", () => {
    const motion = fixture();
    motion.send("pointerdown", 0);
    const first = motion.control.animate.mock.results[0]?.value;
    motion.blur();
    expect(first.cancel).toHaveBeenCalledOnce();
    motion.send("pointerdown", 0);
    expect(motion.control.animate).toHaveBeenCalledTimes(2);
    expect(first.cancel).toHaveBeenCalledOnce();
    motion.cleanup?.();
  });

  it("cancels an active touch when the page becomes hidden without a blur event", () => {
    const motion = fixture();
    motion.send("pointerdown", 0, "touch", true, 17);
    const active = motion.control.animate.mock.results[0]?.value;
    motion.visibility(true);
    expect(active.cancel).toHaveBeenCalledOnce();
    expect(motion.control.style.scale).toBe("");
    motion.send("pointerdown", 0, "touch", true, 18);
    expect(motion.control.animate).toHaveBeenCalledTimes(2);
    motion.cleanup?.();
  });

  it("preserves active pointer feedback for a visibility event while the page is still visible", () => {
    const motion = fixture();
    motion.send("pointerdown", 0, "touch", true, 17);
    const active = motion.control.animate.mock.results[0]?.value;
    motion.visibility(false);
    expect(active.cancel).not.toHaveBeenCalled();
    motion.cleanup?.();
  });

  it("releases a cancelled press regardless of the cancellation button code", () => {
    const motion = fixture();
    motion.send("pointerdown", 0);
    expect(motion.control.animate).toHaveBeenCalledTimes(1);
    motion.send("pointercancel", -1);
    expect(motion.control.animate).toHaveBeenCalledTimes(2);
    expect(motion.control.animate.mock.calls.at(-1)?.[0]).toEqual(expect.arrayContaining([expect.objectContaining({ scale: "1" })]));
    motion.cleanup?.();
  });

  it("releases a control that becomes disabled during a press", () => {
    const motion = fixture();
    motion.send("pointerdown", 0);
    motion.control.disabled = true;
    motion.send("pointerup", 0);
    expect(motion.control.animate).toHaveBeenCalledTimes(2);
    motion.cleanup?.();
  });

  it.each(["pointerup", "pointercancel"] as const)(
    "releases a touch action when %s arrives outside the pressed control",
    type => {
      const motion = fixture();
      motion.send("pointerdown", 0, "touch");
      expect(motion.control.animate).toHaveBeenCalledTimes(1);
      // Touch pointerout is deliberately ignored: a drag is not a hover exit.
      motion.send("pointerout", -1, "touch");
      expect(motion.control.animate).toHaveBeenCalledTimes(1);
      motion.send(type, -1, "touch", false);
      expect(motion.control.animate).toHaveBeenCalledTimes(2);
      expect(motion.control.animate.mock.calls.at(-1)?.[0])
        .toEqual(expect.arrayContaining([expect.objectContaining({ scale: "1" })]));
      motion.cleanup?.();
    },
  );

  it("does not release an active touch because a different pointer ended", () => {
    const motion = fixture();
    motion.send("pointerdown", 0, "touch", true, 7);
    motion.send("pointerup", -1, "touch", false, 8);
    expect(motion.control.animate).toHaveBeenCalledTimes(1);
    motion.send("pointerup", -1, "touch", false, 7);
    expect(motion.control.animate).toHaveBeenCalledTimes(2);
    motion.cleanup?.();
  });

  it.each(["focusout", "pointerout"] as const)(
    "does not override a held touch press on unrelated %s",
    type => {
      const motion = fixture();
      motion.send("pointerdown", 0, "touch", true, 7);
      motion.leave(type);
      expect(motion.control.animate).toHaveBeenCalledTimes(1);
      motion.send("pointercancel", -1, "touch", false, 7);
      expect(motion.control.animate).toHaveBeenCalledTimes(2);
      motion.cleanup?.();
    },
  );

  it("keeps a control pressed until its last owning touch pointer ends", () => {
    const motion = fixture();
    motion.send("pointerdown", 0, "touch", true, 11);
    motion.send("pointerdown", 0, "touch", true, 12);
    expect(motion.control.animate).toHaveBeenCalledTimes(2);

    motion.send("pointerup", -1, "touch", false, 11);
    expect(motion.control.animate).toHaveBeenCalledTimes(2);

    motion.send("pointercancel", -1, "touch", false, 12);
    expect(motion.control.animate).toHaveBeenCalledTimes(3);
    expect(motion.control.animate.mock.calls.at(-1)?.[0])
      .toEqual(expect.arrayContaining([expect.objectContaining({ scale: "1" })]));
    motion.cleanup?.();
  });

  it("does not start a press from secondary buttons or disabled controls", () => {
    const motion = fixture();
    motion.send("pointerdown", 2);
    motion.control.disabled = true;
    motion.send("pointerdown", 0);
    expect(motion.control.animate).not.toHaveBeenCalled();
    motion.cleanup?.();
  });

  it.each([
    { key: "Enter", options: { composing: true }, description: "IME composition" },
    { key: "Enter", options: { ctrl: true }, description: "Ctrl+Enter" },
    { key: "Enter", options: { alt: true }, description: "Alt+Enter" },
    { key: " ", options: { meta: true }, description: "Meta+Space" },
    { key: "Enter", options: { handled: true }, description: "previously handled Enter" },
  ])("does not animate modified/native-owned $description input", ({ key, options }) => {
    const motion = fixture();
    motion.key("keydown", key, options);
    motion.key("keyup", key, options);
    expect(motion.control.animate).not.toHaveBeenCalled();
    motion.cleanup?.();
  });

  it("keeps a shared action pressed until both keyboard and touch owners release", () => {
    const motion = fixture();
    motion.key("keydown", "Enter");
    motion.send("pointerdown", 0, "touch", true, 21);
    expect(motion.control.animate).toHaveBeenCalledTimes(2);
    motion.key("keyup", "Enter");
    expect(motion.control.animate).toHaveBeenCalledTimes(2);
    motion.send("pointerup", -1, "touch", false, 21);
    expect(motion.control.animate).toHaveBeenCalledTimes(3);
    expect(motion.control.animate.mock.calls.at(-1)?.[0])
      .toEqual(expect.arrayContaining([expect.objectContaining({ scale: "1" })]));
    motion.cleanup?.();
  });

  it("does not animate a keyup with no owned press after IME composition ends", () => {
    const motion = fixture();
    motion.key("keydown", "Enter", { composing: true });
    motion.key("keyup", "Enter");
    expect(motion.control.animate).not.toHaveBeenCalled();
    motion.cleanup?.();
  });

  it.each([{ ctrl: true }, { handled: true }, { composing: true }])(
    "releases an owned keyboard press even when the keyup becomes modified or handled: %o",
    options => {
      const motion = fixture();
      motion.key("keydown", "Enter");
      expect(motion.control.animate).toHaveBeenCalledTimes(1);
      motion.key("keyup", "Enter", options);
      expect(motion.control.animate).toHaveBeenCalledTimes(2);
      expect(motion.control.animate.mock.calls.at(-1)?.[0])
        .toEqual(expect.arrayContaining([expect.objectContaining({ scale: "1" })]));
      motion.cleanup?.();
    },
  );

  it("does not animate a stray Enter keyup with no preceding keydown", () => {
    const motion = fixture();
    motion.key("keyup", "Enter");
    expect(motion.control.animate).not.toHaveBeenCalled();
    motion.cleanup?.();
  });

  it.each(["Enter", " "])("releases %j after the action becomes disabled", key => {
    const motion = fixture();
    motion.key("keydown", key);
    expect(motion.control.animate).toHaveBeenCalledTimes(1);
    motion.control.disabled = true;
    motion.key("keyup", key);
    expect(motion.control.animate).toHaveBeenCalledTimes(2);
    motion.cleanup?.();
  });
});

describe("site motion pointer release ownership", () => {
  it.each(["pointerup", "pointercancel"])("ignores an unowned %s on an action", type => {
    const motion = fixture();
    motion.send(type, -1, "touch");
    expect(motion.control.animate).not.toHaveBeenCalled();
    motion.cleanup?.();
  });
  it("does not animate a secondary-button release", () => {
    const motion = fixture();
    motion.send("pointerdown", 2);
    motion.send("pointerup", 2);
    expect(motion.control.animate).not.toHaveBeenCalled();
    motion.cleanup?.();
  });
  it("does not animate another action after an unrelated pointer releases", () => {
    const motion = fixture();
    motion.send("pointerdown", 0, "touch", true, 11);
    motion.send("pointerup", 0, "touch", true, 12, true);
    expect(motion.control.animate).toHaveBeenCalledTimes(1);
    expect(motion.otherControl.animate).not.toHaveBeenCalled();
    motion.send("pointerup", 0, "touch", true, 11, true);
    expect(motion.control.animate).toHaveBeenCalledTimes(2);
    expect(motion.otherControl.animate).not.toHaveBeenCalled();
    motion.cleanup?.();
  });
});
