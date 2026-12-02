"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { AcknowledgementPdfButton } from "@/components/acknowledgement-pdf-button";
import { CopyPrivateLinkButton } from "@/components/copy-private-link";
import { PrintButton } from "@/components/print-button";
import { donationIntentLabel } from "@/lib/donation-intent";
import { parsePrivateDonationAcknowledgementLocation } from "@/lib/private-donation-ack-location";
import { formatAcknowledgementINR, isAcknowledgementResponse, type AcknowledgementRecord } from "@/lib/private-record-response";



const RATE_LIMITED = "rate-limited";

export function DonationAcknowledgementClient({ reference }: { reference: string }) {
  const [record, setRecord] = useState<AcknowledgementRecord | null | "error" | "busy" | undefined>(undefined);
  const [attempt, retry] = useState(0);
  const credential = useRef<[string, string | null]>([reference, null]);

  useEffect(() => {
    let controller: AbortController | undefined;
    let active = true;
    const frame = window.requestAnimationFrame(() => {
      setRecord(undefined);
      const resolvedToken = parsePrivateDonationAcknowledgementLocation(window.location.search, window.location.hash)
        ?? (credential.current[0] === reference ? credential.current[1] : null);
      credential.current = [reference, resolvedToken];
      if (window.location.search || window.location.hash) {
        window.history.replaceState(null, "", window.location.pathname);
      }

      if (!resolvedToken) {
        setRecord(null);
        return;
      }

      controller = new AbortController();
      void fetch("/api/donations/acknowledgement", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reference, token: resolvedToken }),
        cache: "no-store",
        signal: controller.signal,
      })
        .then(async response => {
          // Rate limiting is not an outage: the donor is told to wait, not that the service is down.
          if (response.status === 429) throw new Error(RATE_LIMITED);
          if (response.status >= 500) throw new Error();
          if (!response.ok) return { found: false } as const;
          const body: unknown = await response.json();
          if (!isAcknowledgementResponse(body, reference)) throw new Error("Invalid private acknowledgement");
          return body;
        })
        .then(result => { if (active) setRecord(result.found ? result : null); })
        .catch(error => {
          if (active && error?.name !== "AbortError") {
            if (error instanceof Error && error.message === RATE_LIMITED) setRecord("busy");
            else setRecord("error");
          }
        });
    });

    return () => {
      active = false;
      window.cancelAnimationFrame(frame);
      controller?.abort();
    };
  }, [reference, attempt]);

  if (record === undefined) {
    return <div className="v2-home v2-state-page"><section className="v2-state-hero"><div className="v2-shell"><p className="v2-section-label">Donation acknowledgement</p><h1>Opening your private transaction record…</h1><p>Checking your private record.</p></div></section></div>;
  }

  if (record === "busy") {
    return <div className="v2-home v2-state-page"><section className="v2-state-hero"><div className="v2-shell"><p className="v2-section-label">Donation acknowledgement</p><h1>Too many attempts.</h1><p>For privacy, a private record can only be opened a limited number of times each hour. Please wait a few minutes, then try again. You do not need to pay again.</p><div className="v2-hero-actions"><button className="v2-button" type="button" onClick={() => { setRecord(undefined); retry(value => value + 1); }}>Try again</button><Link className="v2-text-link" href="/contact">Contact Amaana →</Link></div></div></section></div>;
  }

  if (!record || record === "error") {
    const failed = record === "error";
    return <div className="v2-home v2-state-page"><section className="v2-state-hero"><div className="v2-shell"><p className="v2-section-label">Donation acknowledgement</p><h1>{failed ? "Unable to open your acknowledgement." : "Private acknowledgement unavailable."}</h1><p>{failed ? "Service temporarily unavailable. Retry without paying again." : "This link is incomplete, invalid or unavailable."} Your record stays private and requires a valid token.</p>{!failed && <p>If you have lost your private link, contact Amaana and quote your donation reference <strong>{reference.slice(0, 80)}</strong>. We can confirm your payment without the link, or you can <Link href="/donations/recover">request a new link by email</Link>. Never share the link, a card number, a UPI PIN or an OTP.</p>}<div className="v2-hero-actions">{failed ? <button className="v2-button" type="button" onClick={() => { setRecord(undefined); retry(value => value + 1); }}>Try again</button> : <Link className="v2-button" href="/appeals">View verified needs</Link>}<Link className="v2-text-link" href="/contact">Contact Amaana →</Link></div></div></section></div>;
  }

  const { donation, presentation } = record;
  // The gateway fee the donor chose to cover is not part of the donation, so it is shown beside it, never inside it.
  const coveredFee = donation.feeContributionAmount ?? 0;
  const totalCharged = Math.round((donation.amount + coveredFee) * 100) / 100;
  return<div className="v2-home v2-receipt-page"><section className="v2-receipt-hero"><div className="v2-shell"><p className="v2-section-label">Donation acknowledgement</p><h1>{presentation.heading}</h1><p>{presentation.summary}</p><div className={`v2-receipt-status ${presentation.tone}`}><span>{presentation.statusLabel}</span><strong>{formatAcknowledgementINR(donation.amount)}</strong><small>{donation.appeal?.title ?? donation.fund?.name}</small></div></div></section><section className="v2-section paper"><div className="v2-shell v2-receipt-layout"><article className="v2-receipt-sheet"><div className="v2-receipt-sheet-head"><div><span>Amaana Foundation</span><h2>Private transaction record</h2></div><strong>{donation.receiptNumber ?? "Pending"}</strong></div><dl><div><dt>Donation reference</dt><dd>{donation.referenceNumber}</dd></div><div><dt>Donor</dt><dd>{donation.donorName}</dd></div><div><dt>{donation.appeal ? "Appeal" : "Fund"}</dt><dd>{donation.appeal?.title ?? donation.fund?.name}</dd></div>{donation.campaign && <div><dt>Seasonal initiative</dt><dd>{donation.campaign.title}: {donation.campaign.units} {donation.campaign.unitLabel} × {formatAcknowledgementINR(donation.campaign.unitPrice)}</dd></div>}{donation.sponsorship && <div><dt>Programme sponsorship</dt><dd>{donation.sponsorship.programme}: {donation.sponsorship.units} {donation.sponsorship.units === 1 ? "unit" : "units"} × {donation.sponsorship.months} {donation.sponsorship.months === 1 ? "month" : "months"} × {formatAcknowledgementINR(donation.sponsorship.monthlyRate)} a month</dd></div>}{donation.batch && <div><dt>Distribution status</dt><dd>{donation.batch.label}: {donation.batch.stageLabel}</dd></div>}<div><dt>Giving intention</dt><dd>{donationIntentLabel(donation.givingIntent)}</dd></div><div><dt>Original amount</dt><dd>{formatAcknowledgementINR(donation.amount)}</dd></div>{coveredFee > 0 && <><div><dt>Payment fee you covered</dt><dd>{formatAcknowledgementINR(coveredFee)}</dd></div><div><dt>Total charged</dt><dd>{formatAcknowledgementINR(totalCharged)}</dd></div></>}{donation.refundedAmount > 0 && <div><dt>Refunded amount</dt><dd>{formatAcknowledgementINR(donation.refundedAmount)}</dd></div>}<div><dt>Status</dt><dd>{presentation.statusLabel}</dd></div><div><dt>Record date</dt><dd>{new Date(donation.recordDate).toLocaleDateString("en-IN", { dateStyle: "long", timeZone: "Asia/Kolkata" })}</dd></div><div><dt>Payment ID</dt><dd>{donation.providerPaymentId ?? (presentation.tone === "pending" ? "Pending verification" : "Not applicable")}</dd></div></dl><div className="v2-receipt-disclaimer"><strong>Important</strong><p>Private transaction acknowledgement; this does not certify Section 80G deduction eligibility.</p>{coveredFee > 0 && <p>The payment fee you covered is not part of your donation. A refund returns that fee first; the refunded amount shown is only the part that reduces your donation.</p>}{donation.sponsorship && <p>This gift supports the Taleem programme, not a named or reserved student. The sponsorship period is paid once and is not a monthly subscription.</p>}</div><PrintButton documentTitle={`Amaana Foundation acknowledgement ${donation.referenceNumber}`} />{presentation.tone === "captured" ? <AcknowledgementPdfButton reference={donation.referenceNumber} getToken={() => credential.current[1]} /> : null}<CopyPrivateLinkButton reference={reference} getToken={() => credential.current[1]} /></article><aside className="v2-receipt-next"><p className="v2-section-label">Continue with context</p><h2>Keep this record private.</h2><p>Explore the work. For payment discrepancies, contact Amaana with your confirmation. Never share OTPs, UPI PINs or card credentials.</p><div className="v2-receipt-links">{donation.appeal ? <Link href={`/appeals/${donation.appeal.slug}`}>Return to this appeal <span>↗</span></Link> : <Link href="/funds">See how our funds are used <span>↗</span></Link>}<Link href="/impact">Explore documented impact <span>↗</span></Link><Link href="/transparency">See our transparency approach <span>↗</span></Link></div></aside></div></section></div>;
}
