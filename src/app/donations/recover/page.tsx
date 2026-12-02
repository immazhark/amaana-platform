import type { Metadata } from "next";
import { ReceiptRecoveryClient } from "@/components/receipt-recovery-client";

export const metadata: Metadata = { title: "Recover your donation acknowledgement", robots: { index: false, follow: false }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";

export default function ReceiptRecoveryPage() {
  return <main id="main-content" className="section"><div className="container narrow">
    <h1>Recover your donation acknowledgement</h1>
    <p className="lead">Lost the private link to your acknowledgement? Enter your donation reference and the email you used. If they match, we email a fresh one-time link to that address. We never confirm here whether a donation exists. This is an acknowledgement, not an 80G tax certificate.</p>
    <ReceiptRecoveryClient />
  </div></main>;
}
