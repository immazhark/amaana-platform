"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";

type State = "form" | "working" | "sent" | "invalid" | "error" | "limited";

/** Both halves of recovery live here: the request form, and the page the emailed link opens. */
export function ReceiptRecoveryClient() {
  const [state, setState] = useState<State>("form");

  useEffect(() => {
    const match = /^#r=([^.]+)\.([\w-]+)$/.exec(window.location.hash);
    if (!match) return;
    window.history.replaceState(null, "", window.location.pathname);
    const controller = new AbortController();
    const frame = window.requestAnimationFrame(() => {
      setState("working");
      Promise.resolve().then(() => fetch("/api/donations/receipt-recovery/redeem", {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: controller.signal,
        body: JSON.stringify({ reference: decodeURIComponent(match[1]!), code: match[2]! }),
      })).then(async response => {
        const data = response.ok ? await response.json() as { path?: unknown } : null;
        if (typeof data?.path === "string" && data.path.startsWith("/donations/")) window.location.replace(data.path);
        else setState(response.status === 429 ? "limited" : "invalid");
      }).catch(error => { if (!controller.signal.aborted) { console.error(error); setState("error"); } });
    });
    return () => { window.cancelAnimationFrame(frame); controller.abort(); };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setState("working");
    try {
      const response = await fetch("/api/donations/receipt-recovery", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reference: String(form.get("reference") ?? ""), email: String(form.get("email") ?? "") }),
      });
      setState(response.ok ? "sent" : response.status === 429 ? "limited" : "error");
    } catch {
      setState("error");
    }
  }

  if (state === "working") return <p role="status">One moment…</p>;
  if (state === "sent") return <p role="status">If those details match a donation, we have emailed a link to the address on it. It works once and expires in 30 minutes. Check your spam folder if it does not arrive.</p>;
  return <>
    {state === "invalid" && <p role="alert">That link has expired or was already used. Request a new one below.</p>}
    {state === "limited" && <p role="alert">Too many attempts. Please wait a little and try again.</p>}
    {state === "error" && <p role="alert">Something went wrong. Please try again, or <Link href="/contact">contact us</Link>.</p>}
    <form onSubmit={submit} className="form-grid">
      <div className="field full"><label htmlFor="recovery-reference">Donation reference</label><input id="recovery-reference" name="reference" required minLength={8} maxLength={80} autoComplete="off" placeholder="AFD-2026-12345678" /></div>
      <div className="field full"><label htmlFor="recovery-email">Email used for the donation</label><input id="recovery-email" name="email" type="email" required maxLength={254} autoComplete="email" /></div>
      <div className="field full"><button className="button" type="submit">Email me a new link</button></div>
    </form>
  </>;
}
