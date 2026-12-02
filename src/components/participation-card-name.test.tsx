import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ParticipationCards, type ParticipationPath } from "./participation-card";

const paths: ParticipationPath[] = [
  { marker: "01", title: "Sponsor a student", copy: "Support a child through school and Quran study.", action: "Explore education sponsorship", href: "/taleem" },
  { marker: "02", title: "General enquiries", copy: "Questions about Amaana.", action: "Email Amaana", href: "mailto:amaanafoundation24@gmail.com" },
  { marker: "03", title: "Follow the work", copy: "Updates from the field.", action: "Open channel", href: "https://www.instagram.com/amaanafoundation/" },
];

describe("participation card accessible name (WCAG 2.5.3)", () => {
  const html = renderToStaticMarkup(<ParticipationCards paths={paths} />);

  it("takes the name from visible content, with no custom aria-label that could drift from it", () => {
    expect(html).not.toContain("aria-label");
  });

  it("keeps title, description and action in the content so the name contains every visible word", () => {
    for (const path of paths) for (const text of [path.title, path.copy, path.action]) expect(html).toContain(text);
  });

  it("discloses the new tab to assistive technology for external links only", () => {
    expect(html.match(/\(opens in a new tab\)/g)).toHaveLength(1);
    const external = html.slice(html.indexOf("https://www.instagram.com"));
    expect(external).toContain('<span class="sr-only"> (opens in a new tab)</span>');
  });
});
