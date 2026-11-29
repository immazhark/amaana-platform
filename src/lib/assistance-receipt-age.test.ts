import { describe, expect, it } from "vitest";
import { assistanceReceiptAge, receiptAgeWhere, type ReceiptAge } from "./assistance-receipt-age";

const now = new Date("2026-11-29T15:00:00.000Z");
const day = 86_400_000;
describe("assistance receipt-age filters", () => {
  it("accepts only the three canonical single-value filters", () => {
    for (const value of ["under-7", "7-to-29", "30-plus"]) expect(assistanceReceiptAge(value)).toBe(value);
    for (const value of [undefined, null, "all", "__proto__", "7", ["under-7"], ["30-plus", "under-7"], { toString: () => "under-7" }]) expect(assistanceReceiptAge(value)).toBeUndefined();
  });
  it("retains the existing query with no selection", () => {
    expect(receiptAgeWhere(undefined, now)).toEqual({});
  });
  it("partitions past dates with no overlap at millisecond boundaries and excludes future receipts", () => {
    const bins = (["under-7", "7-to-29", "30-plus"] as const).map(age => receiptAgeWhere(age, now));
    const matches = (timestamp: number) => bins.map(bin => {
      const bounds = bin.createdAt!;
      return (!bounds.gt || timestamp > bounds.gt.getTime()) && timestamp <= bounds.lte.getTime();
    });
    for (const [age, index] of [[0, 0], [7 * day - 1, 0], [7 * day, 1], [30 * day - 1, 1], [30 * day, 2], [300 * day, 2]] as const) {
      expect(matches(now.getTime() - age)).toEqual([0, 1, 2].map(i => i === index));
    }
    expect(matches(now.getTime() + 1)).toEqual([false, false, false]);
  });
  it("fails closed for invalid clocks and invalid normalized selections", () => {
    expect(() => receiptAgeWhere("under-7", new Date(NaN))).toThrow("Invalid receipt-age clock");
    expect(() => receiptAgeWhere("bad" as ReceiptAge, now)).toThrow("Invalid receipt-age selection");
  });
});
