import type { Metadata } from "next";

const BRAND_SUFFIX = " | Amaana Foundation";
const MAX_DISPLAYED = 62; // search results show roughly 60 characters; one or two of slack

/** The shortest faithful document title for a long editorial headline. The page's own wording is kept: a long title uses
 * the name before its first " — ", a leading year moves to the end, and when the brand suffix would still overflow the
 * title stands alone. The on-page heading, OpenGraph and JSON-LD titles are not touched. */
export function seoTitle(headline: string): NonNullable<Metadata["title"]> {
  const full = headline.trim();
  if (full.length + BRAND_SUFFIX.length <= MAX_DISPLAYED) return full;
  const compact = compactHeadline(full);
  if (compact.length + BRAND_SUFFIX.length <= MAX_DISPLAYED) return compact;
  return { absolute: compact.length <= MAX_DISPLAYED ? compact : truncateAtWord(compact, MAX_DISPLAYED) };
}

function compactHeadline(title: string) {
  const [first = "", ...rest] = title.split(" — ").map(part => part.trim());
  if (!rest.length) return title;
  const remainder = rest.join(" — ");
  if (/^\d{4}$/.test(first) && remainder) return `${remainder} (${first})`;
  return first.length >= 12 ? first : title;
}

function truncateAtWord(text: string, max: number) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), 1)).trimEnd()}…`;
}
