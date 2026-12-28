import { ProgrammeArtwork, hasProgrammeArtwork } from "@/components/programme-artwork";
import { UIIcon } from "@/components/ui-icon";
import { SectionHeading } from "@/components/section-heading";
import { BodyCarousel } from "@/components/body-carousel";
import "./home-showcase.css";
import "./home-documentary.css";
import type { Metadata } from "next";
import Link from "next/link";
import { AppealCard } from "@/components/appeal-card";
import { WorkVisualPlaceholder } from "@/components/work-visual-placeholder";
import { getHomepageAppeals } from "@/lib/public-content";
import { HomeGrowth, HomeTrust } from "@/components/home-evidence";
import { getHomepageDiscoveryData } from "@/lib/public-page-data";
import { PublicMedia } from "@/components/public-media";
import { ScrollCarousel } from "@/components/scroll-carousel";
import { programmeCategories, programmes } from '@/lib/master-copy';
import { ConfiguredHomeSlide } from "@/components/home-story-slide";
import { getHomeCarouselConfig, getHomeCarouselImages } from "@/lib/home-carousel-data";
import { collectCarouselImageRequests, composeHomeSlides, defaultHomeConfig, defaultHomeSlides } from "@/lib/home-carousel";
import { logServerError } from "@/lib/server-log";
import { HomeHighlights } from "@/components/home-highlights";
import { programmeCategoryPath } from '@/lib/programme-category-routing';
import { selectIdentityPublicImage } from '@/lib/public-media';
import { openGraphShareImages, twitterShareImages } from '@/lib/social-share-media';

// Appeal eligibility changes with time; never serve an expired fundraiser from ISR HTML.
// Reviewed database projections retain their independent bounded caches.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: { absolute: "Amaana Foundation | Charity & Relief in Hyderabad" },
  description: "Amaana Foundation supports verified needs in Hyderabad through education, seasonal relief, emergency response and assistance with dignity and transparency.",
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    url: "/",
    title: "Amaana Foundation | Charity & Relief in Hyderabad",
    description: "Verified education, relief and community support in Hyderabad, delivered with dignity, transparency and accountability.",
    images: openGraphShareImages(),
  },
  twitter: {
    card: "summary_large_image",
    title: "Amaana Foundation | Charity & Relief in Hyderabad",
    description: "Verified education, relief and community support in Hyderabad, delivered with dignity, transparency and accountability.",
    images: twitterShareImages(),
  },
};

/** A failed read is logged by source only and must not take the whole homepage down. */
function unavailable<T>(source: "appeals" | "carousel-config" | "carousel-images", fallback: T) {
  return () => {
    logServerError("homepage.read_unavailable", { source });
    return fallback;
  };
}

export default async function HomePage() {
  const [appealsRead, discovery, config] = await Promise.all([
    getHomepageAppeals(20).catch(unavailable("appeals", null)),
    getHomepageDiscoveryData(),
    getHomeCarouselConfig().then(stored => stored.config).catch(unavailable("carousel-config", defaultHomeConfig)),
  ]);
  const liveAppeals = appealsRead ?? [];
  const appeals = liveAppeals.slice(0, 3);
  const { images, coverByUrl } = await getHomeCarouselImages(
    collectCarouselImageRequests(config, new Set(liveAppeals.map(appeal => appeal.slug))),
    liveAppeals.map(appeal => appeal.coverImageUrl),
  ).catch(unavailable("carousel-images", { images: new Map(), coverByUrl: new Map() }));
  const appealImages = liveAppeals.map(appeal =>
    appeal.coverImageUrl ? coverByUrl.get(appeal.coverImageUrl) ?? null : null,
  );
  const appealTemplate = defaultHomeSlides[0];
  if (!appealTemplate) throw new Error("Homepage carousel requires a default slide template");
  const appealSlides = liveAppeals.map((appeal, index) => ({ ...appealTemplate, id: `appeal-${appeal.slug}`, eyebrow: 'Current verified appeal', title: appeal.title, description: appeal.summary, primaryLabel: 'View this appeal', primaryHref: `/appeals/${appeal.slug}`, secondaryLabel: 'Support this need', secondaryHref: `/donate/${appeal.slug}`, appealSlug: appeal.slug, image: appealImages[index] ? `asset:${appealImages[index]!.id}` : 'logo', imageAlt: appealImages[index]?.altText || '', order: index }));
  appealImages.forEach(asset => { if (asset) images.set(asset.id, asset); });
  const heroSlides = composeHomeSlides(config, appealSlides);
  const hasOpenAppeals = liveAppeals.length > 0;
  const publicProgrammeSlugs = new Set(discovery.publishedProgrammeSlugs);
  const eidProgrammePublished = publicProgrammeSlugs.has("eid-gift-kits");
  const visibleProgrammeCategories = programmeCategories.filter(category => {
    const destination = programmeCategoryPath(category.slug);
    if (destination.startsWith("/our-work/")) {
      const destinationSlug = destination.slice("/our-work/".length);
      return Boolean(destinationSlug) && publicProgrammeSlugs.has(destinationSlug);
    }

    return programmes.some(programme =>
      programme.causeSlug === category.slug
      && !("parentSlug" in programme)
      && publicProgrammeSlugs.has(programme.slug),
    );
  });
  const programmeMedia = new Map(
    discovery.causes.map(cause => [
      cause.slug,
      cause.initiatives.map(initiative => selectIdentityPublicImage(initiative.mediaAssets)).find(Boolean),
    ] as const),
  );



  return (
    <div className="v3-home">
      <section className="v3-home-banner" aria-labelledby="amaana-home-title">
        <div className="amaana-backdrop-emblem" aria-hidden="true" />
        <h1
          id="amaana-home-title"
          style={{
            position: "absolute",
            inlineSize: 1,
            blockSize: 1,
            overflow: "hidden",
            clipPath: "inset(50%)",
            whiteSpace: "nowrap",
          }}
        >
          Amaana Foundation — Trust, Turned Into Action.
        </h1>
        <ScrollCarousel cinematic label="Amaana Foundation story and featured work" mode="hero" className="v3-home-banner-carousel" autoAdvanceMs={7000}>
          {heroSlides.map((slide, index) => <ConfiguredHomeSlide key={slide.id} slide={slide} asset={images.get(slide.image.slice(6))} priority={index === 0} />)}
        </ScrollCarousel>
      </section>

      <HomeHighlights />

      {visibleProgrammeCategories.length > 0 && (
        <section className="v3-section v3-work" aria-labelledby="featured-work-title">
          <div className="v3-shell">
            <SectionHeading eyebrow="How Amaana serves" title="Different Needs. One Standard of Care." subtitle="Some needs return every year. Others arrive without warning. Amaana’s work therefore combines recurring programmes with verified case-led assistance—from Eid Gift Kits and Qurbani distribution to Taleem, winter relief, emergency response and urgent medical or financial support." id="featured-work-title" />
            <BodyCarousel label="Amaana programme areas" variant="home-showcase" className="v3-work-carousel" autoAdvanceMs={6500}>
              {visibleProgrammeCategories.map((category, index) => {
                const media = programmeMedia.get(category.slug);
                return (
                  <Link className="v3-work-card" href={programmeCategoryPath(category.slug)} key={category.slug}>
                    <div className="v3-work-card-media">
                      {hasProgrammeArtwork(category.slug) ? <ProgrammeArtwork slug={category.slug} decorative /> : media ? (
                        <PublicMedia asset={media} sizes="(max-width: 700px) 86vw, 30rem" />
                      ) : (
                        <WorkVisualPlaceholder label={category.title} />
                      )}
                    </div>
                    <div className="v3-work-card-body">
                      <small>{String(index + 1).padStart(2, '0')} · Our Work</small>
                      <h3>{category.title}</h3>
                      <p>{category.summary}</p>
                      <span>Explore programme <UIIcon name="next" /></span>
                    </div>
                  </Link>
                );
              })}
            </BodyCarousel>
          </div>
        </section>
      )}

      <HomeGrowth eidProgrammePublished={eidProgrammePublished} />
      <HomeTrust hasOpenAppeals={hasOpenAppeals} />

      <section className="v3-section v3-appeals" aria-labelledby="appeals-title">
        <div className="v3-shell">
          <SectionHeading eyebrow={<>Current verified appeals</>} title={<>When there is a need, we share it responsibly.</>} subtitle={<>Active public appeals appear here after review. Completed work remains available even when there is no current fundraising appeal.</>} id="appeals-title" className="v3-section-head" titleClassName="v3-heading" />

          {appeals.length ? (
            <div className={`grid appeal-grid${appeals.length === 1 ? " appeal-feature" : ""}`}>
              {appeals.map(appeal => <AppealCard key={appeal.slug} appeal={appeal} />)}
            </div>
          ) : (
            <div className="v3-empty">
              <div>
                {appealsRead ? (
                  <>
                    <h3>No Public Appeal Is Open Right Now</h3>
                    <p>That does not mean the work has stopped. You can explore completed cases or ask about Amaana’s recurring initiatives. New urgent appeals will appear here after verification.</p>
                  </>
                ) : (
                  <>
                    <h3>We Could Not Load Current Appeals</h3>
                    <p>This is a temporary problem on our side and says nothing about whether an appeal is open. Please try again in a few minutes, or contact Amaana.</p>
                  </>
                )}
              </div>
              <div className="v3-actions">
                <Link className="v3-btn" href="/our-work">Explore our work</Link>
                <Link className="v2-text-link" href="/contact">Contact Amaana →</Link>
              </div>
            </div>
          )}
        </div>
      </section>

    </div>
  );
}
