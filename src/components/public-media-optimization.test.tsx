import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PublicMedia } from "./public-media";

const asset = {
  id: "approved-photo",
  kind: "IMAGE" as const,
  title: null,
  publicUrl: "https://amaanafoundation.org/media/approved.webp",
  externalUrl: null,
  altText: "Approved community outreach photo",
  caption: null,
  sourceYear: 2026,
  width: 1200,
  height: 800,
};

describe("public media image optimization", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("uses responsive Next image output for managed photos on the configured app origin", () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://amaanafoundation.org");
    const html = renderToStaticMarkup(PublicMedia({ asset }));
    expect(html).toContain("/_next/image?url=%2Fmedia%2Fapproved.webp");
    expect(html).toContain("loading=\"lazy\"");
    expect(html).toContain('alt="Approved community outreach photo"');
  });

  it("omits empty figcaption when reviewed image caption is whitespace-only", () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://amaanafoundation.org");
    const html = renderToStaticMarkup(PublicMedia({
      asset: { ...asset, caption: "   ", sourceYear: null },
    }));
    expect(html).not.toContain("<figcaption>");
  });

  it("does not precede the year with an orphaned caption delimiter", () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://amaanafoundation.org");
    const html = renderToStaticMarkup(PublicMedia({
      asset: { ...asset, caption: " \t ", sourceYear: 2026 },
    }));
    expect(html).toContain("<figcaption>2026</figcaption>");
    expect(html).not.toContain(" · 2026");
  });

  it("trims the approved caption before rendering it with source year", () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://amaanafoundation.org");
    const html = renderToStaticMarkup(PublicMedia({
      asset: { ...asset, caption: " Reviewed scene  ", sourceYear: 2026 },
    }));
    expect(html).toContain("<figcaption>Reviewed scene · 2026</figcaption>");
  });


  it("uses an accessible document fallback when title and caption contain only whitespace", () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://amaanafoundation.org");
    const html = renderToStaticMarkup(PublicMedia({
      asset: { ...asset, kind: "DOCUMENT", publicUrl: "/media/reviewed-document.pdf",
        title: "  ", caption: "\t  ", altText: null },
    }));
    expect(html).toContain("<h3>View approved source</h3>");
    expect(html).toContain('aria-label="Open approved source: approved source (new tab)"');
    expect(html).not.toContain("<h3>  </h3>");
  });

  it("prefers a trimmed approved document caption when title is blank", () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://amaanafoundation.org");
    const html = renderToStaticMarkup(PublicMedia({
      asset: { ...asset, kind: "DOCUMENT", publicUrl: "/media/reviewed-document.pdf",
        title: "  ", caption: " Reviewed document summary  ", altText: null },
    }));
    expect(html).toContain("<h3>Reviewed document summary</h3>");
    expect(html).toContain('aria-label="Open approved source: Reviewed document summary (new tab)"');
  });

  it("keeps native VIDEO blocked until verified synchronized captions are available", () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://amaanafoundation.org");
    const html = renderToStaticMarkup(PublicMedia({
      asset: { ...asset, kind: "VIDEO", publicUrl: "/media/reviewed-video.mp4",
        title: "Reviewed video", caption: "Recorded service", altText: null },
    }));
    expect(html).toBe("");
  });

  it("uses readable source fallback for a reviewed external video link", () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://amaanafoundation.org");
    const html = renderToStaticMarkup(PublicMedia({
      asset: { ...asset, kind: "EXTERNAL_VIDEO", publicUrl: null,
        externalUrl: "https://media.amaana.example/approved-video",
        title: "  ", caption: "\t", altText: null },
    }));
    expect(html).toContain("<h3>View approved source</h3>");
    expect(html).toContain('aria-label="Open approved source: approved source (new tab)"');
  });

  it("keeps reviewed CDN media direct and lazy without authorizing remote optimization", () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://amaanafoundation.org");
    vi.stubEnv("PUBLIC_MEDIA_BASE_URL", "https://cdn.amaana.example");
    const html = renderToStaticMarkup(PublicMedia({
      asset: { ...asset, publicUrl: "https://cdn.amaana.example/approved.webp" },
    }));
    expect(html).toContain('src="https://cdn.amaana.example/approved.webp"');
    expect(html).toContain('loading="lazy"');
    expect(html).not.toContain("/_next/image?");
  });
  it("uses responsive gated URLs only for canonical managed images with known dimensions", () => {
    const path = "/media/2026/123e4567-e89b-12d3-a456-426614174000.webp";
    const html = renderToStaticMarkup(PublicMedia({ asset: { ...asset, publicUrl: path, width: 2400, height: 1600 } }));
    expect(html).toContain(path + "?w=384 384w");
    expect(html).toContain(path + "?w=1280 1280w");
    expect(html).not.toContain("/_next/image?");
    expect(renderToStaticMarkup(PublicMedia({ asset: { ...asset, publicUrl: path, width: null, height: null } }))).not.toContain("?w=");
  });

  it("never embeds managed year/key media in the optimizer or inline placeholder", () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://amaanafoundation.org");
    const html = renderToStaticMarkup(PublicMedia({ asset: {
      ...asset, publicUrl: "/media/2026/approved.webp",
      placeholder: "data:image/webp;base64,AAAA",
    } }));
    expect(html).toContain('src="/media/2026/approved.webp"');
    expect(html).not.toContain("/_next/image?");
    expect(html).not.toContain("data:image/webp");
    expect(html).toContain('loading="lazy"');
  });

  it("does not repeat a caption that already says the same thing as the alt text", () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://amaanafoundation.org");
    const same = renderToStaticMarkup(PublicMedia({ asset: { ...asset, altText: "Cash handed over to the family.", caption: " cash handed over to the family. " } }));
    expect(same).toContain('alt=""');
    expect(same).toContain("<figcaption>");
    const different = renderToStaticMarkup(PublicMedia({ asset: { ...asset, caption: "2026 distribution" } }));
    expect(different).toContain('alt="Approved community outreach photo"');
  });
});
