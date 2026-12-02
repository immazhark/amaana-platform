import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/" }));
vi.mock("next/link", () => ({ default: ({ children, ...props }: ComponentProps<"a">) => <a {...props}>{children}</a> }));
vi.mock("next/image", () => ({ default: () => null }));

import { EidGrowthExplorer } from "./eid-growth-explorer";
import { SiteFooter } from "./site-footer";

// WCAG 2.5.3 (Label in Name). axe reads the DOM text, where inline elements with no whitespace between them
// concatenate ("AMAANAFOUNDATION"), not the spaced text a sighted visitor sees. Measured on production: the footer
// lockup failed on every page for this reason.
const norm = (value: string) => value.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim().toLowerCase();

describe("AF accessible-name parity (label in name)", () => {
  it("keeps whitespace between the footer brand words so the visible text is AMAANA FOUNDATION", () => {
    const html = renderToStaticMarkup(<SiteFooter />);
    const lockup = html.match(/<a[^>]*footer-brand-lockup[^>]*aria-label="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    expect(lockup, "footer lockup link").not.toBeNull();
    expect(norm(lockup![2]!)).toBe("amaana foundation");
    expect(norm(lockup![1]!)).toContain(norm(lockup![2]!));
  });

  it("names every Eid year summary with its visible year, count and caption", () => {
    const html = renderToStaticMarkup(<EidGrowthExplorer />);
    const summaries = [...html.matchAll(/<summary aria-label="([^"]+)">([\s\S]*?)<\/summary>/g)];
    expect(summaries).toHaveLength(7);
    for (const [, label, inner] of summaries) {
      // Element text exactly as the DOM concatenates it (no spaces added between elements), minus aria-hidden parts.
      const visible = norm(inner!.replace(/<(strong|span|small|b|i)\b[^>]*aria-hidden="true"[^>]*>[\s\S]*?<\/\1>/g, ""));
      expect(norm(label!)).toContain(visible);
    }
  });
});
