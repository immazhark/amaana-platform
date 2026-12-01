"use client";

import Link from "next/link";
import { UIIcon } from "./ui-icon";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { hyderabadClock, remindersFor } from "@/lib/daily-companion";
import { parseLiveRailItems, type LiveRailItem } from "@/lib/live-rail";
import type { CompanionPanelKind } from "@/components/islamic-companion-panel";

type Moon = {
  day: number;
  month: number;
  label: string;
  authority: string;
  sourceUrl: string;
};

type MoonState = {
  date: string;
  moon: Moon | null;
};

const IslamicCompanionPanel = lazy(() =>
  import("@/components/islamic-companion-panel").then(module => ({
    default: module.IslamicCompanionPanel,
  })),
);

function CompanionIcon({ kind }: { kind: "book" | "moon" }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {kind === "book"
        ? <><path d="M12 5c-3-2-7-2-10-1v15c3-1 7-1 10 1 3-2 7-2 10-1V4c-3-1-7-1-10 1Z" /><path d="M12 5v15" /></>
        : <path d="M20.5 14A9 9 0 0 1 10 3.5 9 9 0 1 0 20.5 14Z" />}
    </svg>
  );
}

export function IslamicCompanion() {
  const [panel, setPanel] = useState<CompanionPanelKind | null>(null);
  const [now, setNow] = useState<Date | null>(null);
  const [confirmedMoon, setConfirmedMoon] = useState<MoonState | null>(null);
  const [reducedMotion, setReducedMotion] = useState(true);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [liveItems, setLiveItems] = useState<LiveRailItem[]>([]);
  const [railIndex, setRailIndex] = useState(0);
  const [railPaused, setRailPaused] = useState(false);
  const companionButton = useRef<HTMLButtonElement>(null);
  const rotationPointerIntent = useRef<boolean | null>(null);

  useEffect(() => {
    const update = () => {
      if (document.hidden) return;
      const next = new Date();
      setNow(previous => previous && Math.floor(previous.getTime() / 60_000) === Math.floor(next.getTime() / 60_000)
        ? previous : next);
    };
    update();
    const timer = window.setInterval(update, 30_000);
    const visible = update;
    document.addEventListener("visibilitychange", visible);

    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const motion = () => setReducedMotion(preference.matches);
    motion();
    preference.addEventListener("change", motion);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", visible);
      preference.removeEventListener("change", motion);
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let timeout: number | undefined;
    let idleHandle: number | undefined;
    const idleWindow = window as Window & typeof globalThis & {
      requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
      cancelIdleCallback?: (handle: number) => void;
    };
    const load = () => {
      fetch("/api/public/live-rail", { cache: "no-store", signal: controller.signal })
        .then(response => response.ok ? response.json() : { items: [] })
        .then((payload: unknown) => {
          if (!controller.signal.aborted) setLiveItems(parseLiveRailItems(payload));
        })
        .catch(() => undefined);
    };

    if (idleWindow.requestIdleCallback) {
      idleHandle = idleWindow.requestIdleCallback(load, { timeout: 1800 });
    } else {
      timeout = window.setTimeout(load, 900);
    }

    return () => {
      controller.abort();
      if (idleHandle !== undefined) idleWindow.cancelIdleCallback?.(idleHandle);
      if (timeout !== undefined) window.clearTimeout(timeout);
    };
  }, []);

  // One Hyderabad clock snapshot serves both the date and reminders.
  const clock = now ? hyderabadClock(now) : null;
  const date = clock?.date ?? "";
  const currentMoon = confirmedMoon?.date === date ? confirmedMoon.moon : null;
  const reminders = now && clock ? remindersFor(now, currentMoon, clock) : [];
  const activeReminder = reminders[0];
  const activeLiveItem = liveItems.length ? liveItems[railIndex % liveItems.length] : null;

  useEffect(() => {
    if (railPaused || reducedMotion || hovered || focused || panel || liveItems.length < 2) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) setRailIndex(index => index + 1);
    }, 12_000);
    return () => window.clearInterval(timer);
  }, [focused, hovered, panel, railPaused, reducedMotion, liveItems.length]);

  const closePanel = useCallback(() => {
    setPanel(null);
    companionButton.current?.focus({ preventScroll: true });
  }, []);

  const onMoonChange = useCallback((value: MoonState) => {
    if (!value.date) return;
    setConfirmedMoon(value);
  }, []);

  return (
    <>
      <section
        className="amaana-reminders"
        aria-label="Amaana reminder and live updates"
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onFocusCapture={() => { setFocused(true); setRailPaused(true); }}
        onBlurCapture={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
        }}
      >
        <div className="amaana-reminder-inner">
          <div className="amaana-reminder-lane" role="group" aria-label="Current reminder">
            <span className="amaana-rail-label">Reminder</span>
            <div className="amaana-reminder-content" aria-live="polite" aria-atomic="true">
              <strong>{activeReminder?.title ?? "A moment for remembrance"}</strong>
              <p>{activeReminder?.text ?? "Daily readings and gentle reminders, on Hyderabad time."}</p>
              {activeReminder && <a className="amaana-reminder-source" href={activeReminder.source} target="_blank" rel="noopener noreferrer">{activeReminder.reference}<span className="sr-only"> (opens in a new tab)</span></a>}
            </div>
          </div>

          <div className="amaana-live-lane" role="group" aria-label="Amaana live updates">
            {!reducedMotion && liveItems.length > 1 ? (
              <button
                type="button"
                className="amaana-live-badge"
                aria-label={`AMAANA LIVE: ${railPaused ? "Resume" : "Pause"} updates`}
                title={`${railPaused ? "Resume" : "Pause"} updates`}
                onPointerDown={event => { if (event.button === 0) rotationPointerIntent.current = !railPaused; }}
                onPointerCancel={() => { rotationPointerIntent.current = null; }}
                onClick={event => {
                  setRailPaused(event.detail > 0 ? (rotationPointerIntent.current ?? !railPaused) : !railPaused);
                  rotationPointerIntent.current = null;
                }}
              >
                <UIIcon name={railPaused ? "play" : "pause"} />AMAANA LIVE
              </button>
            ) : <span className="amaana-live-badge"><span aria-hidden="true" />AMAANA LIVE</span>}
            {activeLiveItem ? (
              <div className="amaana-live-content" aria-live={!railPaused && !reducedMotion && liveItems.length > 1 ? "off" : "polite"} aria-atomic="true">
                <span className="amaana-reminder-eyebrow">{activeLiveItem.eyebrow}</span>
                <strong>{activeLiveItem.title}</strong>
                <span className="amaana-live-actions">
                  <Link className="amaana-live-link" href={activeLiveItem.detailsHref}>{activeLiveItem.detailsCta}</Link>
                  <Link className="amaana-live-cta" href={activeLiveItem.supportHref}>{activeLiveItem.supportCta}<span aria-hidden="true"> →</span></Link>
                </span>
              </div>
            ) : (
              <div className="amaana-live-content">
                <span className="amaana-reminder-eyebrow">Foundation updates</span>
                <strong>Explore Amaana&apos;s public work.</strong>
                <span className="amaana-live-actions">
                  <Link className="amaana-live-cta" href="/our-work">Explore our work<span aria-hidden="true"> →</span></Link>
                </span>
              </div>
            )}
          </div>
        </div>
      </section>

      <aside className="amaana-companion" aria-label="Amaana daily companions">
        <div className="amaana-companion-dock">
          <button
            ref={companionButton}
            type="button"
            aria-expanded={panel !== null}
            aria-controls="amaana-companion-panel"
            onClick={() => setPanel(value => value ? null : "readings")}
          >
            <span className="amaana-companion-dock-icons" aria-hidden="true"><CompanionIcon kind="book" /><CompanionIcon kind="moon" /></span>
            <span><strong>Amaana Companion</strong><small>Qur’an · Hadith · Salah · Hijri</small></span>
          </button>
        </div>

        {panel && (
          <Suspense
            fallback={
              <div
                className="amaana-companion-panel"
                id="amaana-companion-panel"
                role="status"
                aria-live="polite"
              >
                <p>Preparing companion…</p>
              </div>
            }
          >
            <IslamicCompanionPanel
              panel={panel}
              date={date}
              now={now}
              onClose={closePanel}
              onPanelChange={setPanel}
              onMoonChange={onMoonChange}
            />
          </Suspense>
        )}
      </aside>
    </>
  );
}
