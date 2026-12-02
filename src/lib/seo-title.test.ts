import { describe, expect, it } from "vitest";
import { seoTitle } from "./seo-title";

const shown = (title: ReturnType<typeof seoTitle>) => typeof title === "string" ? `${title} | Amaana Foundation` : (title as { absolute: string }).absolute;

describe("seoTitle", () => {
  it("leaves a title that already fits", () => {
    expect(seoTitle("Standing With Aliza")).toBe("Standing With Aliza");
  });

  it("keeps the name before the first dash and the brand", () => {
    expect(seoTitle("Winter Drive 2025–26 — Warmth for Children and Vulnerable Families")).toBe("Winter Drive 2025–26");
    expect(seoTitle("Amaana Taleem Initiative — Education Support With Purpose and Accountability")).toBe("Amaana Taleem Initiative");
  });

  it("moves a leading year to the end rather than dropping the description", () => {
    expect(seoTitle("2026 — Our Largest Documented Dates Distribution Yet")).toEqual({ absolute: "Our Largest Documented Dates Distribution Yet (2026)" });
  });

  it("stands alone without the brand suffix when the headline has no dash", () => {
    expect(seoTitle("Responding to Families During the COVID-19 Crisis")).toEqual({ absolute: "Responding to Families During the COVID-19 Crisis" });
  });

  it("never exceeds the displayed limit", () => {
    for (const title of [
      "A very long headline without any separator that keeps going well past what a search result will show",
      "2022 — Expanding Reach and Responding to Individual Needs for Families Across Hyderabad and Beyond",
    ]) expect(shown(seoTitle(title)).length).toBeLessThanOrEqual(62);
  });
});
