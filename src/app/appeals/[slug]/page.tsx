import { SectionHeading } from "@/components/section-heading";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BreadcrumbStructuredData } from "@/components/breadcrumb-structured-data";
import { AppealStructuredData } from "@/components/appeal-structured-data";
import { PageHero } from "@/components/page-hero";
import { WorkVisualPlaceholder } from "@/components/work-visual-placeholder";
import { PublicMedia } from "@/components/public-media";
import { MobileSupportBar } from "@/components/mobile-support-bar";
import { AppealShare } from "@/components/appeal-share";
import { getAppealSearchPrivacy } from "@/lib/appeal-search-privacy";
import { plainPublicText } from "@/lib/plain-public-text";
import { storyBlocks } from "@/lib/story-blocks";
import { publicAppealShareCopy } from "@/lib/public-appeal-share";
import { normalizeSafePublicMediaUrl } from "@/lib/public-media";
import { openGraphShareImages, twitterShareImages } from "@/lib/social-share-media";
import { formatINR, isAppealOpenForDonations } from "@/lib/appeals";
import { getAppealCoverMedia, getAppealPageData } from "@/lib/public-page-data";
import fundingStyles from "./appeal-detail-layout.module.css";
import { seoTitle } from "@/lib/seo-title";
import { metaDescription } from "@/lib/meta-description";

type Props = { params: Promise<{ slug: string }> };
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const [appeal, confidentialityLevel] = await Promise.all([getAppealPageData(slug), getAppealSearchPrivacy(slug)]);
  if (!appeal) return { title: "Appeal not found" };
  const canonical = `/appeals/${appeal.slug}`;
  const highlySensitive = confidentialityLevel === "HIGHLY_SENSITIVE" || confidentialityLevel === "UNVERIFIED";
  const { title: metadataTitle, summary: metadataDescription } = publicAppealShareCopy(appeal.title, plainPublicText(appeal.summary), highlySensitive);
  return { title: seoTitle(metadataTitle), description: metaDescription(metadataDescription), alternates: { canonical }, robots: highlySensitive ? { index: false, follow: true, nocache: true } : undefined, openGraph: { type: "article", url: canonical, title: `${metadataTitle} | Amaana Foundation`, description: metadataDescription, publishedTime: appeal.publishedAt?.toISOString(), images: openGraphShareImages() }, twitter: { card: "summary_large_image", title: `${metadataTitle} | Amaana Foundation`, description: metadataDescription, images: twitterShareImages() } };
}

export default async function AppealDetailPage({ params }: Props) {
  const { slug } = await params;
  const [appeal, confidentialityLevel] = await Promise.all([
    getAppealPageData(slug),
    getAppealSearchPrivacy(slug),
  ]);
  if (!appeal) notFound();
  const coverUrl = normalizeSafePublicMediaUrl(appeal.coverImageUrl);
  const coverMedia = await getAppealCoverMedia(coverUrl);
  const raised = appeal.amountRaised.toNumber();
  const goal = appeal.goalAmount.toNumber();
  // Show actual small progress: ₹500 of ₹5,00,000 is 0.1%, not 0%.
  const progress = goal > 0 ? Math.min(100, Math.round((raised / goal) * 1_000) / 10) : 0;
  const progressLabel = raised > 0 && progress === 0 ? "Less than 0.1%" : `${progress}%`;
  const isOpen = isAppealOpenForDonations(appeal);
  const highlySensitive = confidentialityLevel === "HIGHLY_SENSITIVE" || confidentialityLevel === "UNVERIFIED";
  const summary = plainPublicText(appeal.summary);
  const story = plainPublicText(appeal.story);
  const shareCopy = publicAppealShareCopy(appeal.title, summary, highlySensitive);

  return (
    <div className="v2-home v2-appeal-detail-page">
      <AppealStructuredData slug={appeal.slug} title={appeal.title} summary={summary} isOpen={isOpen} highlySensitive={highlySensitive} />
      <BreadcrumbStructuredData items={[{ name: "Home", path: "/" }, { name: "Verified Appeals", path: "/appeals" }, { name: shareCopy.title, path: `/appeals/${appeal.slug}` }]} />
      <PageHero
        variant="level2"
        eyebrow={`${appeal.category.replaceAll("_", " ")} · ${appeal.beneficiaryLocation || "Location withheld"} · ${isOpen ? "Open appeal" : "Appeal closed"}`}
        title={appeal.title}
        description={<p>{summary}</p>}
        actions={[{ label: "Back to current appeals", href: "/appeals", secondary: true }, ...(isOpen ? [{ label: "Support this appeal", href: `/donate/${appeal.slug}` } as const] : [])]}
        visual={coverMedia ? <PublicMedia asset={coverMedia} priority /> : <WorkVisualPlaceholder label={appeal.title} />}
      />

      <section className={`v2-appeal-funding-strip ${fundingStyles.section}`} aria-label="Appeal funding status">
        <div className={`v2-shell ${fundingStyles.shell}`}>
          <aside className={`v2-appeal-donation-panel ${fundingStyles.fundingPanel}`} aria-describedby="appeal-payment-boundary">
            <div className={fundingStyles.metric}>
              <span>Raised so far</span>
              <strong>{formatINR(raised)}</strong>
              <small>of {formatINR(goal)} fundraising target</small>
            </div>
            <div className={fundingStyles.progressArea}>
              <div className={fundingStyles.progressHeader}>
                <span>Fundraising progress</span><strong>{progressLabel}</strong>
              </div>
              <div className="v2-appeal-progress" role="progressbar" aria-label={`${appeal.title} funding progress`}
                aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}
                aria-valuetext={`${formatINR(raised)} raised of ${formatINR(goal)}; ${progressLabel} funded`}>
                <span style={{ width: `${progress}%` }} />
              </div>
              <p>Domestic donations · INR only</p>
            </div>
            <div className={fundingStyles.actionArea}>
              {isOpen
                ? <Link className={`v2-button v2-appeal-donate-button ${fundingStyles.donateButton}`} href={`/donate/${appeal.slug}`}>Support this appeal</Link>
                : <span className="v2-appeal-closed">This appeal is closed</span>}
              <p className="v2-appeal-secure-note" id="appeal-payment-boundary">Secure online checkout through Razorpay. Direct UPI and bank transfers require reconciliation. Domestic Indian contributions only.</p>
            </div>
          </aside>
          <AppealShare title={shareCopy.title} summary={shareCopy.summary} path={`/appeals/${appeal.slug}`} />
        </div>
      </section>

      <section className="v2-appeal-context-strip" aria-label="How this appeal is handled"><div className="v2-shell"><div><span>01</span><strong>Reviewed need</strong><small>Information assessed before publication</small></div><div><span>02</span><strong>Public-safe story</strong><small>Private proofs remain private</small></div><div><span>03</span><strong>Tracked support</strong><small>Progress stays attached to this appeal</small></div><div><span>04</span><strong>Known updates</strong><small>Only confirmed outcomes are published</small></div></div></section>

      <section className="v2-section paper"><div className="v2-shell v2-appeal-story-grid"><div className="v2-appeal-story-aside"><p className="v2-section-label">The need</p><h2>{appeal.beneficiaryDisplayName ?? "A verified request for support"}</h2>{isOpen ? <div className="v2-appeal-story-cta"><p><strong>{formatINR(raised)}</strong> <small>of {formatINR(goal)} fundraising target</small></p><Link className="v2-button v2-appeal-donate-button" href={`/donate/${appeal.slug}`}>Support this appeal</Link></div> : null}</div><div className="v2-appeal-story-copy"><div className="v2-appeal-story">{storyBlocks(story).map((block, index) => block.kind === "heading" ? <h3 key={index}>{block.text}</h3> : block.kind === "list" ? <ul key={index}>{block.items.map((item, itemIndex) => <li key={itemIndex}>{item}</li>)}</ul> : <p key={index}>{block.text}</p>)}</div><div className="v2-appeal-privacy-note"><span>Privacy boundary</span><p>Only information approved for public sharing appears here. Supporting documents used during review remain private.</p></div></div></div></section>

      {appeal.updates.length > 0 && <section className="v2-section dark v2-appeal-updates"><div className="v2-shell"><SectionHeading eyebrow={<>Field updates</>} title={<>What is known, as it becomes known.</>} subtitle={<>Updates record confirmed developments without filling gaps with assumptions.</>} /><div className="v2-appeal-update-line">{appeal.updates.map((update, index) => <article key={update.id}><span>{String(index + 1).padStart(2, "0")}</span><small>{update.publishedAt?.toLocaleDateString("en-IN", { dateStyle: "long", timeZone: "Asia/Kolkata" })}</small><h3>{update.title}</h3><p>{update.content}</p></article>)}</div></div></section>}

      <section className="v2-section v2-appeal-giving-note"><div className="v2-shell v2-appeal-giving-note-grid"><div><p className="v2-section-label">{isOpen ? "Before you give" : "After the appeal"}</p><h2 className="v2-section-title">{isOpen ? "Support should begin with understanding." : "A closed appeal remains part of the record."}</h2></div><div><p>{isOpen ? "Review the need and its confirmed context before contributing. Support through this page is attached specifically to this published appeal." : "Fundraising has ended, but the public record remains available so the need, progress and confirmed updates do not disappear when an appeal closes."}</p><div className="v2-hero-actions">{isOpen && <Link className="v2-button" href={`/donate/${appeal.slug}`}>Support this appeal</Link>}<Link className="v2-text-link" href="/how-we-verify">How Amaana reviews requests →</Link></div></div></div></section>

      <section className="v2-closing"><div className="v2-shell"><SectionHeading eyebrow={<>Continue exploring</>} title={<>See the wider work behind the record.</>} subtitle={<>Explore completed initiatives and Amaana&apos;s approach to public accountability.</>} /><div className="v2-hero-actions v2-hero-actions-centered"><Link className="v2-button" href="/our-work">Explore our work</Link><Link className="v2-text-link" href="/transparency">Transparency →</Link></div></div></section>
      {isOpen ? <MobileSupportBar href={`/donate/${appeal.slug}`} label="Support this appeal" context={`${formatINR(Math.max(goal - raised, 0))} remaining verified need`} /> : null}
    </div>
  );
}
