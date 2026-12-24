import type { Metadata } from "next";
import { PageHero } from "@/components/page-hero";
import { ReceiptRecoveryClient } from "@/components/receipt-recovery-client";

export const metadata: Metadata = { title: "Recover your donation acknowledgement", robots: { index: false, follow: false }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";

export default function ReceiptRecoveryPage() {
  // The root layout already provides <main>; this page renders only its content.
  return <div className="v2-home">
    <PageHero
      variant="information"
      eyebrow="Donation acknowledgement"
      title="Recover your donation acknowledgement"
      description={<p>Lost the private link to your acknowledgement? Enter your donation reference and the email you used. If they match, we email a fresh one-time link to that address. We never confirm here whether a donation exists. This is an acknowledgement, not an 80G tax certificate.</p>}
    />
    <section className="v2-section paper"><div className="v2-shell"><div className="container narrow">
      <ReceiptRecoveryClient />
    </div></div></section>
  </div>;
}
