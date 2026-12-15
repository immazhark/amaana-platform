import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ProgrammeArtwork, hasProgrammeArtwork } from "./programme-artwork";

describe("programme artwork selection", () => {
  it.each(["constructor", "toString", "valueOf", "__proto__"])(
    "does not promote inherited Object keys to artwork: %s",
    slug => {
      expect(hasProgrammeArtwork(slug)).toBe(false);
      expect(renderToStaticMarkup(<ProgrammeArtwork slug={slug} />)).toBe("");
    },
  );

  it("keeps documented programme and category artwork available", () => {
    for (const slug of ["eid-gift-kits", "ramadan-eid", "amaana-taleem", "winter-relief"]) {
      expect(hasProgrammeArtwork(slug)).toBe(true);
      expect(renderToStaticMarkup(<ProgrammeArtwork slug={slug} />)).toContain("data-programme-artwork");
    }
    expect(hasProgrammeArtwork("unknown-programme")).toBe(false);
  });

  it("gives the image an empty alt when it sits inside a link that already has visible text", () => {
    expect(renderToStaticMarkup(<ProgrammeArtwork slug="winter-relief" decorative />)).toContain('alt=""');
    expect(renderToStaticMarkup(<ProgrammeArtwork slug="winter-relief" />)).toContain("Photo collage of winter essentials");
  });

  it("loads eagerly only when it is the page hero (AF-R054: it was the lazy LCP image)", () => {
    expect(renderToStaticMarkup(<ProgrammeArtwork slug="winter-relief" />)).toContain('loading="lazy"');
    expect(renderToStaticMarkup(<ProgrammeArtwork slug="winter-relief" priority />)).not.toContain('loading="lazy"');
  });
});
