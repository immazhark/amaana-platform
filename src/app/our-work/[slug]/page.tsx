import { metaDescription } from "@/lib/meta-description";
import { PUBLIC_DETAIL_MEDIA_LIMIT } from "@/lib/public-content";
import { toPublicGalleryItems } from "@/lib/public-gallery-projection";
import bannerStyles from "@/components/initiative-banner.module.css";
import { selectInitiativeBannerImage } from "@/lib/initiative-banner-media";
import { SectionHeading } from "@/components/section-heading";
import "./campaign.css";
import { BreadcrumbStructuredData } from "@/components/breadcrumb-structured-data";
import { PageHero } from "@/components/page-hero";
import { ProgrammeDetail } from "@/components/programme-detail";
import { WorkVisualPlaceholder } from "@/components/work-visual-placeholder";
import { programmeBySlug, programmeCategories } from "@/lib/master-copy";
import { dedupeRenderablePublicMediaByUrl, resolvePublicMediaUrl, selectIdentityPublicImage } from "@/lib/public-media";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { PublicMedia } from "@/components/public-media";
import { getInitiativePageData } from "@/lib/public-page-data";
import { buildPublicRecordFallback, programmeStoryParagraphs, heroTeaser } from "@/lib/public-copy";
import { CampaignMediaGallery } from "@/components/campaign-media-gallery";
import { PublicContentStructuredData } from "@/components/public-content-structured-data";
import { isAppealOpenForDonations } from "@/lib/appeals";
import { openGraphShareImages, twitterShareImages } from "@/lib/social-share-media";
import { canExposePublicAppeal } from "@/lib/public-environment";
import { legacyOurWorkRoute } from "@/lib/our-work-routing";
import { seoTitle } from "@/lib/seo-title";

export const dynamic = "force-dynamic";

function formatYears(startYear: number | null, endYear: number | null, year: number | null) {
  if (year) return String(year);
  if (startYear && endYear) return startYear === endYear ? String(startYear) : `${startYear}–${endYear}`;
  if (startYear) return `${startYear} onward`;
  return "Documented initiative";
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const legacyRoute = legacyOurWorkRoute(slug);
  if (legacyRoute?.kind === "category") {
    const category = programmeCategories.find(item => item.slug === legacyRoute.categorySlug);
    if (!category) return { title: "Initiative not found" };
    const canonical = legacyRoute.destination;
    return {
      title: seoTitle(category.title),
      description: metaDescription(category.summary),
      alternates: { canonical },
      openGraph: {
        type: "website",
        url: canonical,
        title: `${category.title} | Amaana Foundation`,
        description: metaDescription(category.summary),
        images: openGraphShareImages(),
      },
      twitter: {
        card: "summary_large_image",
        title: `${category.title} | Amaana Foundation`,
        description: metaDescription(category.summary),
        images: twitterShareImages(),
      },
    };
  }

  if (legacyRoute?.kind === "initiative") {
    const programme = programmeBySlug(legacyRoute.targetSlug);
    if (!programme) {
      return {
        title: "Initiative not found",
        alternates: { canonical: legacyRoute.destination },
      };
    }
    const canonical = legacyRoute.destination;
    return {
      title: seoTitle(programme.title),
      description: metaDescription(programme.summary),
      alternates: { canonical },
      openGraph: {
        type: "article",
        url: canonical,
        title: `${programme.title} | Amaana Foundation`,
        description: metaDescription(programme.summary),
        images: openGraphShareImages(),
      },
      twitter: {
        card: "summary_large_image",
        title: `${programme.title} | Amaana Foundation`,
        description: metaDescription(programme.summary),
        images: twitterShareImages(),
      },
    };
  }

  const initiative = await getInitiativePageData(slug);
  if (!initiative) return { title: "Initiative not found" };
  const canonical = `/our-work/${initiative.slug}`;
  const identity = selectIdentityPublicImage(initiative.mediaAssets);
  const leadImage = identity ? resolvePublicMediaUrl(identity) ?? undefined : undefined;
  return { title: seoTitle(initiative.title), description: metaDescription(initiative.summary), alternates: { canonical }, openGraph: { type: "article", url: canonical, title: `${initiative.title} | Amaana Foundation`, description: metaDescription(initiative.summary), images: openGraphShareImages(leadImage, identity?.altText ?? initiative.title) }, twitter: { card: "summary_large_image", title: `${initiative.title} | Amaana Foundation`, description: metaDescription(initiative.summary), images: twitterShareImages(leadImage) } };
}

export default async function InitiativePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const legacyRoute = legacyOurWorkRoute(slug);
  if (legacyRoute) {
    permanentRedirect(legacyRoute.destination);
  }
  if (programmeBySlug(slug)) return <ProgrammeDetail slug={slug} />;
  const initiative = await getInitiativePageData(slug);
  if (!initiative) notFound();

  const media = dedupeRenderablePublicMediaByUrl(initiative.mediaAssets);
  const leadMedia = selectInitiativeBannerImage(media) ?? null;
  const gallery = media;
  const period = formatYears(initiative.startYear, initiative.endYear, initiative.year);
  const paragraphs = programmeStoryParagraphs(initiative.summary, initiative.story || initiative.summary);
  const fallbackStory = buildPublicRecordFallback({ metric: initiative.primaryMetric, metricLabel: initiative.primaryMetricLabel });
  const activeAppeals = initiative.appeals.filter(appeal => canExposePublicAppeal(appeal) && isAppealOpenForDonations(appeal));
  const isTaleemInitiative = initiative.slug.startsWith("taleem-");

  return (
    <div className="v2-home campaign-page canonical-programme">
      <PublicContentStructuredData
        type="WebPage"
        title={initiative.title}
        description={initiative.summary}
        path={`/our-work/${initiative.slug}`}
        publishedAt={initiative.publishedAt}
        modifiedAt={initiative.updatedAt}
        imageUrl={leadMedia ? resolvePublicMediaUrl(leadMedia) : null}
        section={initiative.cause.title}
      />
      <BreadcrumbStructuredData items={[{ name: "Home", path: "/" }, { name: "Our Work", path: "/our-work" }, { name: initiative.title, path: `/our-work/${initiative.slug}` }]} />
      <div className="v2-shell campaign-breadcrumb"><nav aria-label="Breadcrumb"><Link href="/">Home</Link><span aria-hidden="true"> / </span><Link href="/our-work">Our work</Link><span aria-hidden="true"> / </span><span>{initiative.title}</span></nav></div>
      <PageHero variant="level2" className={leadMedia ? bannerStyles.photo : undefined} eyebrow={`${initiative.cause.title} · ${period}`} title={initiative.title} description={<p>{heroTeaser(initiative.summary)}</p>} actions={[{label:"Read about the drive",href:"#campaign-story"},...(gallery.length>0?[{label:"View media and updates",href:"#campaign-gallery",secondary:true} as const]:[])]} visual={leadMedia ? <PublicMedia asset={leadMedia} priority sizes="(max-width: 900px) 90vw, 45vw" /> : <WorkVisualPlaceholder label={initiative.title} className="campaign-lead-placeholder" />} />

      <section className="campaign-story" id="campaign-story"><div className="v2-shell campaign-story-layout"><div><p className="v2-section-label">The record</p><h2>How this work unfolded</h2>{initiative.primaryMetric && <div className="campaign-outcome"><strong>{initiative.primaryMetric}</strong><p>{initiative.primaryMetricLabel}</p></div>}</div><div className="campaign-story-copy">{paragraphs.length > 0 ? paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>) : <p>{fallbackStory}</p>}</div></div></section>

      {gallery.length > 0 && <section className="campaign-gallery" id="campaign-gallery"><div className="v2-shell"><SectionHeading className="campaign-section-heading" eyebrow="Programme photographs" title="From the drive" subtitle="Original photographs, privacy-protected videos and campaign updates from this edition." /><CampaignMediaGallery items={toPublicGalleryItems(gallery)} /><div className="campaign-gallery-grid">{gallery.filter(asset => asset.kind !== "IMAGE").map(asset => <PublicMedia asset={asset} key={asset.id} />)}</div></div></section>}

      {initiative.mediaAssets.length >= PUBLIC_DETAIL_MEDIA_LIMIT && <div className="v2-shell"><Link prefetch={false} className="v2-text-link" href={`/media-archive/initiative/${encodeURIComponent(initiative.slug)}`}>Browse the complete approved media archive</Link></div>}
      {initiative.stories.length > 0 && <section className="campaign-related v2-shell"><h2>Stories connected to this work</h2><div className="v2-field-grid">{initiative.stories.map(story => <Link className="v2-field-story" href={`/stories/${story.slug}`} key={story.id}><h3>{story.title}</h3><p>{story.summary}</p><span className="v2-text-link">Read the story</span></Link>)}</div></section>}
      {initiative.faithContent.length > 0 && <section className="campaign-related v2-shell"><h2>Faith and reflections</h2>{initiative.faithContent.map(item => <article key={item.id}><h3>{item.title}</h3><p>{item.excerpt}</p><Link href={`/faith-and-reflections/${item.slug}`}>Read reflection</Link></article>)}</section>}
      {isTaleemInitiative && <section className="campaign-related v2-shell"><SectionHeading eyebrow="Continue the work" title="Sponsor a student through Amaana Taleem." subtitle="Explore sponsorship for Hifdh, Quran Nazira, or a child’s school or college education." /><Link className="v2-button" href="/get-involved/sponsor-education">Explore education sponsorship</Link></section>}
      <section className="campaign-next"><div className="v2-shell"><SectionHeading eyebrow="Continue exploring" title="Be part of what comes next." subtitle="Explore more of Amaana’s work or contribute your time and skills." /><div className="v2-hero-actions"><Link className="v2-button" href="/our-work">Explore all our work</Link><Link className="v2-text-link" href="/get-involved">Volunteer with Amaana</Link></div>{activeAppeals.length > 0 && <div className="campaign-appeals"><h3>Current appeals connected to this work</h3>{activeAppeals.map(appeal => <p key={appeal.id}><Link href={`/appeals/${appeal.slug}`}>{appeal.title}</Link></p>)}</div>}</div></section>
    </div>
  );
}
