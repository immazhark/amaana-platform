import { describe, expect, it } from "vitest";
import { APPLICANT_MESSAGE_MAX_LENGTH, ApplicantMessageError, normalizeApplicantMessage } from "./assistance-applicant-message";

describe("normalizeApplicantMessage", () => {
  it("treats absent or blank input as no message", () => {
    expect(normalizeApplicantMessage(null)).toBeNull();
    expect(normalizeApplicantMessage(undefined)).toBeNull();
    expect(normalizeApplicantMessage("  \r\n \t ")).toBeNull();
  });
  it("trims and normalises line endings and runs of blank lines", () => {
    expect(normalizeApplicantMessage("  Please bring the hospital bill. \r\n\r\n\r\n\r\nThank you  ")).toBe("Please bring the hospital bill.\n\nThank you");
  });
  it("accepts exactly the maximum and rejects one more", () => {
    expect(normalizeApplicantMessage("a".repeat(APPLICANT_MESSAGE_MAX_LENGTH))).toHaveLength(APPLICANT_MESSAGE_MAX_LENGTH);
    expect(() => normalizeApplicantMessage("a".repeat(APPLICANT_MESSAGE_MAX_LENGTH + 1))).toThrow(ApplicantMessageError);
  });
  it.each(["see https://example.org/pay", "visit www.example.in", "write to help@example.com", "open pay.example.io now", "call tel:+910000000000", "mailto:a@b.co"])(
    "refuses links and contact addresses: %s", text => expect(() => normalizeApplicantMessage(text)).toThrow(ApplicantMessageError));
  it("refuses control characters", () => {
    expect(() => normalizeApplicantMessage("hello\u0000world")).toThrow(ApplicantMessageError);
  });
  it("allows ordinary amounts, dates and reference text", () => {
    expect(normalizeApplicantMessage("We can support up to ₹25,000 for the treatment. Reference AF-2026-0042, by 15 Dec.")).toContain("₹25,000");
  });
});
