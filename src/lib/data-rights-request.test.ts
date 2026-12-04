import { describe, expect, it } from "vitest";
import {
  DATA_RIGHTS_TARGET_DAYS, DataRightsError, assertTransition, createDataRightsReference, dataRightsDueAt, isOverdue, nextDataRightsStatuses, parseNewDataRightsRequest,
} from "./data-rights-request";

describe("data rights request rules", () => {
  it("sets the internal target from the received date", () => {
    const received = new Date("2026-12-02T10:00:00Z");
    expect(dataRightsDueAt(received).toISOString()).toBe(new Date(received.getTime() + DATA_RIGHTS_TARGET_DAYS * 86_400_000).toISOString());
  });
  it("allows only forward transitions and no change out of a closed status", () => {
    expect(nextDataRightsStatuses("RECEIVED")).toEqual(["IDENTITY_CHECKED", "REFUSED"]);
    expect(assertTransition("IN_PROGRESS", "COMPLETED")).toBe("COMPLETED");
    expect(() => assertTransition("RECEIVED", "COMPLETED")).toThrow(DataRightsError);
    expect(() => assertTransition("COMPLETED", "IN_PROGRESS")).toThrow(DataRightsError);
    expect(() => assertTransition("REFUSED", "RECEIVED")).toThrow(DataRightsError);
    expect(() => assertTransition("RECEIVED", "NONSENSE")).toThrow(DataRightsError);
  });
  it("is overdue only while still open and past the date", () => {
    const now = new Date("2027-01-10T00:00:00Z");
    const past = new Date("2027-01-01T00:00:00Z");
    expect(isOverdue({ status: "IN_PROGRESS", dueAt: past }, now)).toBe(true);
    expect(isOverdue({ status: "COMPLETED", dueAt: past }, now)).toBe(false);
    expect(isOverdue({ status: "RECEIVED", dueAt: new Date("2027-02-01T00:00:00Z") }, now)).toBe(false);
  });
  it("makes a prefixed six-digit reference", () => {
    expect(createDataRightsReference(new Date("2026-12-02T00:00:00Z"))).toMatch(/^DSR-2026-\d{6}$/);
  });
});

describe("parseNewDataRightsRequest", () => {
  const ok = { kind: "ERASURE", relatedReference: " afd-2026-12345678 ", note: "Asked by post; identity to be checked." };
  it("normalises a valid case", () => {
    expect(parseNewDataRightsRequest(ok)).toEqual({ kind: "ERASURE", relatedReference: "AFD-2026-12345678", note: "Asked by post; identity to be checked." });
    expect(parseNewDataRightsRequest({ kind: "GRIEVANCE", relatedReference: "", note: "" })).toEqual({ kind: "GRIEVANCE", relatedReference: null, note: null });
  });
  it.each([
    ["unknown kind", { ...ok, kind: "DELETE_EVERYTHING" }],
    ["malformed reference", { ...ok, relatedReference: "a b c" }],
    ["long note", { ...ok, note: "x".repeat(501) }],
    ["email in the note", { ...ok, note: "write to donor@example.org" }],
    ["phone in the note", { ...ok, note: "call 98765 43210 today" }],
  ])("rejects %s", (_name, input) => {
    expect(() => parseNewDataRightsRequest(input)).toThrow(DataRightsError);
  });
});

describe("data rights text input boundary", () => {
  const valid = { kind: "ACCESS", relatedReference: "", note: "" };

  it.each([
    { ...valid, kind: ["ACCESS"] },
    { ...valid, kind: { toString: (): string => "ACCESS" } },
    { ...valid, relatedReference: ["AFD-2026-12345678"] },
    { ...valid, relatedReference: 12345678 },
    { ...valid, note: false },
    { ...valid, note: new File(["synthetic"], "synthetic.txt") },
  ])("rejects non-text input %# without coercion", input => {
    expect(() => parseNewDataRightsRequest(input)).toThrow(DataRightsError);
  });

  it("retains optional nullish fields", () => {
    expect(parseNewDataRightsRequest({ kind: "ACCESS", relatedReference: null, note: undefined })).toEqual({
      kind: "ACCESS", relatedReference: null, note: null,
    });
  });
});
