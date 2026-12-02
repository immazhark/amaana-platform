import { describe, expect, it } from "vitest";
import { renderNotificationEmail } from "./notification-templates";

describe("notification email templates", () => {
  it("marks donation messages as normal acknowledgements", () => {
    const email = renderNotificationEmail("donation-acknowledgement", { referenceNumber: "AMN-123", givingIntent: "ZAKAT" });
    expect(email.text).toContain("not an 80G tax certificate");
    expect(email.text).toContain("Giving intention: Zakat");
    expect(email.html).toContain("AMN-123");
    expect(email.html).toContain("Zakat");
  });


  it("thanks for a donation without calling every gift an appeal, and never claims a tax benefit", () => {
    const email = renderNotificationEmail("donation-acknowledgement", { referenceNumber: "AMN-123", givingIntent: "SADAQAH" });
    expect(email.html).toContain("Thank you for your donation to Amaana Foundation.");
    expect(email.html).not.toMatch(/appeal/i);
    expect(email.text).not.toMatch(/appeal/i);
    for (const forbidden of [/tax[- ]deductible/i, /tax benefit/i, /claim a deduction/i, /80G (approved|registered|exempt)/i]) {
      expect(email.text).not.toMatch(forbidden);
      expect(email.html).not.toMatch(forbidden);
    }
  });

  it("escapes a hostile reference so a donation email cannot inject markup", () => {
    const email = renderNotificationEmail("donation-acknowledgement", { referenceNumber: "<img src=x onerror=alert(1)>", givingIntent: "SADAQAH" });
    expect(email.html).not.toContain("<img");
    expect(email.html).toContain("&lt;img");
  });

  it("renders the controlled operational acceptance without sensitive case data", () => {
    const email = renderNotificationEmail("operational-email-acceptance", {
      acceptanceType: "transactional-email",
    });

    expect(email.subject).toMatch(/transactional email acceptance/i);
    expect(email.text).toContain("controlled transactional-email acceptance");
    expect(email.text).toContain("no donor, beneficiary, payment or assistance-case data");
    expect(email.html).not.toContain("reference");
    expect(email.html).not.toContain("4111 1111 1111 1111");
    expect(email.html).not.toContain("123456789012");
    expect(email.html).not.toContain("IFSC0001234");
  });

  it("renders refund notifications with only the approved transaction summary", () => {
    const email = renderNotificationEmail("donation-refund-processed", {
      referenceNumber: "AFD-2026-12345678",
      refundAmount: "₹250",
      refundState: "partial refund",
    });

    expect(email.subject).toMatch(/refund processed/i);
    expect(email.text).toContain("partial refund");
    expect(email.text).toContain("₹250");
    expect(email.text).toContain("AFD-2026-12345678");
    expect(email.html).not.toContain("4111 1111 1111 1111");
    expect(email.html).not.toContain("123456789012");
    expect(email.html).not.toContain("IFSC0001234");
  });

  it("escapes untrusted template values", () => {
    const email = renderNotificationEmail("assistance-request-received", { referenceNumber: "<script>alert(1)</script>" });
    expect(email.html).not.toContain("<script>");
    expect(email.html).toContain("&lt;script&gt;");
  });

  it("rejects unknown templates", () => {
    expect(() => renderNotificationEmail("unknown", {})).toThrow("Unsupported notification template");
  });
});

describe("assistance message pointer email", () => {
  it("points to the private tracking page and carries only the reference, never message text", () => {
    const email = renderNotificationEmail("assistance-message-available", { referenceNumber: "AF-SYNTH-09", applicantMessage: "SECRET-TEXT" });
    expect(email.subject).toBe("There is an update on your Amaana request");
    expect(email.text).toContain("AF-SYNTH-09");
    expect(email.text).toContain("private tracking link");
    expect(email.text + email.html).not.toContain("SECRET-TEXT");
  });
  it("escapes the reference", () => {
    expect(renderNotificationEmail("assistance-message-available", { referenceNumber: "<script>x</script>" }).html).not.toContain("<script>");
  });
});
