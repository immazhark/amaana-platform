"use client";

import { UIIcon } from "./ui-icon";
import { useEffect, useState } from "react";

export function BackToTop() {
  const [visible, setVisible] = useState(false);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    let frame: number | null = null;
    const update = () => {
      frame = null;
      setVisible(current => {
        const next = window.scrollY > 720;
        return current === next ? current : next;
      });
    };
    const schedule = () => {
      if (frame !== null) return;
      frame = window.requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    return () => {
      window.removeEventListener("scroll", schedule);
      if (frame !== null) window.cancelAnimationFrame(frame);
    };
  }, []);

  // Keep an owned keyboard focus target mounted until the user moves focus.
  if (!visible && !focused) return null;

  return (
    <button
      className="amaana-back-to-top"
      type="button"
      aria-label="Back to top"
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onClick={() => {
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        document.querySelector<HTMLElement>("main#main")?.focus({ preventScroll: true });
        window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
      }}
    >
      <UIIcon name="up" />
    </button>
  );
}
