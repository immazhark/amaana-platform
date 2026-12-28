import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  appeals: vi.fn(), config: vi.fn(), images: vi.fn(), trustees: vi.fn(), log: vi.fn(),
}));
vi.mock("@/lib/public-content", () => ({ getHomepageAppeals: mocks.appeals }));
vi.mock("@/lib/public-page-data", () => ({
  getHomepageDiscoveryData: async () => ({ initiatives: [], causes: [], publishedProgrammeSlugs: [] }),
}));
vi.mock("@/lib/home-carousel-data", () => ({ getHomeCarouselConfig: mocks.config, getHomeCarouselImages: mocks.images }));
vi.mock("@/lib/about-media", () => ({ getAboutOriginMedia: async () => null }));
vi.mock("@/lib/team-data", () => ({ getPublishedTrustees: mocks.trustees }));
vi.mock("@/lib/server-log", () => ({ logServerError: mocks.log }));

import AboutPage from "./about/page";
import HomePage from "./page";
import { defaultHomeConfig } from "@/lib/home-carousel";

const outage = () => new Error("private-host.example: compute quota exceeded");
const noImages = { images: new Map(), coverByUrl: new Map() };

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.appeals.mockResolvedValue([]);
  mocks.config.mockResolvedValue({ config: defaultHomeConfig, revision: 0 });
  mocks.images.mockResolvedValue(noImages);
  mocks.trustees.mockResolvedValue([]);
});

it("keeps the homepage up during a database outage without claiming that no appeal is open", async () => {
  mocks.appeals.mockRejectedValue(outage());
  mocks.config.mockRejectedValue(outage());
  mocks.images.mockRejectedValue(outage());
  const html = renderToStaticMarkup(await HomePage());
  expect(html).toContain("Trust, Turned Into Action");
  expect(html).toContain("We Could Not Load Current Appeals");
  expect(html).not.toContain("No Public Appeal Is Open Right Now");
  expect(html).not.toContain("private-host");
  expect(mocks.log.mock.calls.map(call => call[1].source)).toEqual(expect.arrayContaining(["appeals", "carousel-config", "carousel-images"]));
  expect(JSON.stringify(mocks.log.mock.calls)).not.toContain("private-host");
});

it("still says no appeal is open when the database confirms it", async () => {
  const html = renderToStaticMarkup(await HomePage());
  expect(html).toContain("No Public Appeal Is Open Right Now");
  expect(html).not.toContain("We Could Not Load Current Appeals");
  expect(mocks.log).not.toHaveBeenCalled();
});

it("keeps /about up when the trustee list cannot be read", async () => {
  mocks.trustees.mockRejectedValue(outage());
  const html = renderToStaticMarkup(await AboutPage());
  expect(html).toContain("Recognition from AMP");
  expect(html).not.toContain("Our Trustees");
  expect(mocks.log).toHaveBeenCalledExactlyOnceWith("about.trustees_read_unavailable");
});
