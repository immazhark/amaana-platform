import { describe, expect, it } from "vitest";
import { ASSISTANCE_QUEUE_LENSES, assistanceQueueLens, assistanceQueueLensWhere } from "./assistance-queue-lens";

describe("assistance reviewer focus", () => {
  it("accepts only fixed options and never reflects arbitrary query values", () => {
    for (const { value } of ASSISTANCE_QUEUE_LENSES) expect(assistanceQueueLens(value)).toBe(value);
    for (const invalid of [undefined, null, "", "__proto__", "unknown", ["no-documents"], { toString: () => "no-documents" }]) {
      expect(assistanceQueueLens(invalid)).toBeUndefined();
      expect(assistanceQueueLensWhere(invalid)).toEqual({});
    }
  });
  it("keeps missing and unknown residence apart from either declaration", () => {
    expect(assistanceQueueLensWhere("residence-unrecorded")).toEqual({ OR: [{ beneficiaryResidence: null }, { beneficiaryResidence: { notIn: ["HYDERABAD_SERVICE_AREA", "OUTSIDE_SERVICE_AREA"] } }] });
    expect(assistanceQueueLensWhere("residence-within")).toEqual({ beneficiaryResidence: "HYDERABAD_SERVICE_AREA" });
    expect(assistanceQueueLensWhere("residence-outside")).toEqual({ beneficiaryResidence: "OUTSIDE_SERVICE_AREA" });
  });
  it("tests presence of existing relations, not inferred review activity", () => {
    expect(assistanceQueueLensWhere("no-documents")).toEqual({ documents: { none: {} } });
    expect(assistanceQueueLensWhere("no-verification")).toEqual({ verification: { is: null } });
  });
});
