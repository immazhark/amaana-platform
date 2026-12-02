import { SectionHeading } from "@/components/section-heading";
import { isPrivateRoute } from "@/lib/public-routing";
import type { ReactNode } from "react";
import { PageHero, type PageHeroVariant } from "@/components/page-hero";
import "@/app/canonical-content.css";

export type ArticleBlock = {
  title: string;
  paragraphs?: string[];
  items?: string[];
  presentation?: "default" | "labelled" | "card-list";
};

export type ArticlePathway = {
  label: string;
  href: string;
  description: string;
};

type CanonicalArticleProps = {
  title: string;
  intro: string;
  eyebrow: string;
  blocks: ArticleBlock[];
  children?: ReactNode;
  heroVariant?: PageHeroVariant;
  heroClassName?: string;
  heroTitleAs?: "h1" | "p";
  heroVisual?: ReactNode;
  heroVisualTitle?: string;
  heroVisualNote?: string;
  bodyClassName?: string;
  heroActions?: { label: string; href: string; secondary?: boolean }[];
  bodyId?: string;
  pathways?: ArticlePathway[];
};

function normalizedNonEmpty(values?: string[]) {
  return values?.map(value => value.trim()).filter((value): value is string => value.length > 0);
}

function normalizeBlocks(blocks: ArticleBlock[]) {
  return blocks
    .map(block => ({
      ...block,
      title: block.title.trim(),
      paragraphs: normalizedNonEmpty(block.paragraphs),
      items: normalizedNonEmpty(block.items),
    }))
    .filter(block => block.title.length > 0 && Boolean(block.paragraphs?.length || block.items?.length));
}

function isSafeInternalPathwayHref(href: string) {
  if (!href.startsWith("/") || href.startsWith("//") ||
      /[\\\s\u0000-\u001F\u007F]/.test(href)) return false;
  const pathname = href.split(/[?#]/, 1)[0] ?? "";
  // A public article must never link to protected or ambiguous encoded routes.
  return /^\/(?:[a-z0-9_-]+(?:\/[a-z0-9_-]+)*)?$/.test(pathname) &&
    !isPrivateRoute(pathname);
}

function normalizePathways(pathways?: ArticlePathway[]) {
  if (!Array.isArray(pathways)) return [];

  const seen = new Set<string>();
  const reviewed: ArticlePathway[] = [];
  for (const candidate of pathways) {
    // Sources and runtime projections can violate static TypeScript contracts.
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) continue;
    const item = candidate as Partial<ArticlePathway>;
    if (typeof item.label !== "string" || typeof item.href !== "string" ||
        typeof item.description !== "string") continue;
    const label = item.label.trim();
    const href = item.href.trim();
    const description = item.description.trim();
    if (!label || !description || !isSafeInternalPathwayHref(href) || seen.has(href)) continue;
    seen.add(href);
    reviewed.push({ label, href, description });
  }
  return reviewed;
}

export function CanonicalArticle({
  title,
  intro,
  eyebrow,
  blocks,
  children,
  heroVariant = "information",
  heroClassName,
  heroTitleAs,
  heroVisual,
  heroVisualTitle,
  heroVisualNote,
  bodyClassName,
  heroActions,
  bodyId,
  pathways,
}: CanonicalArticleProps) {
  const visibleBlocks = normalizeBlocks(blocks);
  const visiblePathways = normalizePathways(pathways);

  return (
    <div className="v2-home canonical-article">
      <PageHero
        variant={heroVariant}
        className={heroClassName}
        titleAs={heroTitleAs}
        eyebrow={heroVariant === "trust" ? "Trust & Policies" : eyebrow}
        title={title}
        description={<p>{intro}</p>}
        actions={heroActions ?? [
          { label: "Explore Our Work", href: "/our-work" },
          { label: "Contact Amaana", href: "/contact", secondary: true },
        ]}
        visual={heroVisual}
        visualKicker={heroVariant === "trust" ? eyebrow : "Amaana Foundation"}
        visualTitle={heroVisualTitle ?? title}
        visualNote={heroVisualNote ?? (heroVariant === "trust"
          ? "A public record of Amaana’s governance, accountability and responsible operating boundaries."
          : "Purpose, evidence and responsible service—presented with clarity.")}
      />

      <section className="v2-section paper" id={bodyId}>
        <div className={`v2-shell canonical-body${bodyClassName ? ` ${bodyClassName}` : ""}`}>
          {visibleBlocks.map((block, index) => (
            <section
              className={`canonical-block${block.presentation === "labelled" ? " canonical-block--labelled" : ""}${block.presentation === "card-list" ? " canonical-block--card-list" : ""}`}
              key={`${block.title}-${index}`}
            >
              {!bodyClassName && !block.presentation && block.paragraphs?.length === 1 && !block.items?.length ? <SectionHeading eyebrow={index === 0 ? eyebrow : undefined} title={block.title} subtitle={block.paragraphs[0]} /> : <><div><p className="v2-section-label" aria-hidden={index === 0 ? undefined : true} style={index === 0 ? undefined : { visibility: "hidden" }}>{eyebrow}</p><h2>{block.title}</h2></div>
              <div>
                {block.paragraphs?.map((paragraph, paragraphIndex) => <p key={paragraphIndex}>{paragraph}</p>)}
                {block.items?.length ? <ul>{block.items.map((item, itemIndex) => <li key={itemIndex}>{item}</li>)}</ul> : null}
              </div></>}
            </section>
          ))}

          {children}

          {visiblePathways.length > 0 && (
            <nav className="canonical-pathways" aria-label="Continue exploring Amaana">
              {visiblePathways.map(pathway => (
                <a className="canonical-pathway" href={pathway.href} key={pathway.href}>
                  <span>{pathway.label}</span>
                  <p>{pathway.description}</p>
                  <strong aria-hidden="true">Continue →</strong>
                </a>
              ))}
            </nav>
          )}
        </div>
      </section>
    </div>
  );
}
