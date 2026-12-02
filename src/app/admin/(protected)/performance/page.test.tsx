import { beforeEach, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const mocks = vi.hoisted(() => ({ permission: vi.fn(), find: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requirePermission: mocks.permission }));
vi.mock("@/lib/prisma", () => ({ prisma: { dailyWebVital: { findMany: mocks.find } } }));
import PerformancePage from "./page";

beforeEach(() => { vi.resetAllMocks(); mocks.permission.mockResolvedValue({}); });

it("requires the owner-only permission before reading any data", async () => {
  mocks.permission.mockRejectedValue(new Error("Synthetic redirect"));
  await expect(PerformancePage()).rejects.toThrow("Synthetic redirect");
  expect(mocks.find).not.toHaveBeenCalled();
});

it("reads a bounded window of count-only columns", async () => {
  mocks.find.mockResolvedValue([]);
  await PerformancePage();
  expect(mocks.permission).toHaveBeenCalledWith("rbac.manage");
  const arg = mocks.find.mock.calls[0]![0];
  expect(arg.take).toBeLessThanOrEqual(2000);
  expect(Object.keys(arg.select).sort()).toEqual(["excellent", "good", "metric", "needsImprovement", "path", "poor"]);
});

it("says plainly when nothing was collected", async () => {
  mocks.find.mockResolvedValue([]);
  expect(renderToStaticMarkup(await PerformancePage())).toMatch(/No field data has been collected/);
});

it("shows a passing metric and a failing page", async () => {
  mocks.find.mockResolvedValue([
    { path: "/", metric: "LCP", excellent: 80, good: 20, needsImprovement: 0, poor: 0 },
    { path: "/give", metric: "INP", excellent: 0, good: 20, needsImprovement: 0, poor: 80 },
  ]);
  const html = renderToStaticMarkup(await PerformancePage());
  expect(html).toMatch(/Passes \(75% or more Good\)/);
  expect(html).toMatch(/\/give/);
  expect(html).toMatch(/20\.0%/);
});
