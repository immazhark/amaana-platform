import { donationIntentLabel } from "@/lib/donation-intent";
import { recoveryCode, recoveryEmailLink } from "@/lib/receipt-recovery";

function appOrigin() {
  try { return new URL(process.env.NEXT_PUBLIC_APP_URL || "https://amaanafoundation.org").origin; } catch { return "https://amaanafoundation.org"; }
}
type TemplatePayload = Record<string, unknown>;

export type RenderedEmail = { subject: string; text: string; html: string };

function escapeHtml(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
}

function value(payload: TemplatePayload, key: string) {
  const item = payload[key];
  return typeof item === "string" ? item : "";
}

function wrap(message: string) {
  return `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#1f2937;max-width:620px"><p>Assalamu alaikum,</p>${message}<p>JazakAllah khair,<br>Amaana Foundation</p><p style="font-size:12px;color:#6b7280">Please do not reply with Aadhaar numbers, banking passwords, card details, UPI PINs or OTPs.</p></div>`;
}

export function renderNotificationEmail(templateKey: string, payload: TemplatePayload, configuredSubject?: string | null): RenderedEmail {
  const reference = value(payload, "referenceNumber");
  const safeReference = escapeHtml(reference);

  if (templateKey === "assistance-request-received") {
    const subject = configuredSubject || "We received your Amaana assistance request";
    return { subject, text: `Assalamu alaikum,\n\nWe received your assistance request. Reference: ${reference}. Keep your tracking details private.\n\nJazakAllah khair,\nAmaana Foundation`, html: wrap(`<p>We received your assistance request.</p><p><strong>Reference:</strong> ${safeReference}</p><p>Please keep your tracking details private. Our team will contact you if more information is required.</p>`) };
  }

  if (templateKey === "assistance-staff-alert") {
    const city = value(payload, "city");
    const category = value(payload, "category").replaceAll("_", " ").toLowerCase();
    const subject = configuredSubject || `New Amaana assistance request: ${reference}`;
    return {
      subject,
      text: `Assalamu alaikum,\n\nA new assistance request requires staff review. Reference: ${reference}. Category: ${category}. City: ${city}. Open the secure admin area to review the request and private documents. Do not forward sensitive information by email.\n\nJazakAllah khair,\nAmaana Foundation`,
      html: wrap(`<p>A new assistance request requires staff review.</p><p><strong>Reference:</strong> ${safeReference}<br><strong>Category:</strong> ${escapeHtml(category)}<br><strong>City:</strong> ${escapeHtml(city)}</p><p>Please use the secure admin area to review the request and any private documents. Do not forward sensitive information by email.</p>`),
    };
  }

  if (templateKey === "assistance-message-available") {
    const subject = configuredSubject || "There is an update on your Amaana request";
    return { subject, text: `Assalamu alaikum,

There is an update on assistance request ${reference}. Please open your private tracking link to read it. The message is not included in this email.

JazakAllah khair,
Amaana Foundation`, html: wrap(`<p>There is an update on assistance request <strong>${safeReference}</strong>.</p><p>Please open your private tracking link to read it. The message is not included in this email.</p>`) };
  }

  if (templateKey === "assistance-status-updated") {
    const status = value(payload, "status").replaceAll("_", " ").toLowerCase();
    const subject = configuredSubject || "Your Amaana request status was updated";
    return { subject, text: `Assalamu alaikum,\n\nThe status of assistance request ${reference} is now: ${status}.\n\nJazakAllah khair,\nAmaana Foundation`, html: wrap(`<p>The status of assistance request <strong>${safeReference}</strong> is now <strong>${escapeHtml(status)}</strong>.</p>`) };
  }

  if (templateKey === "donation-receipt-recovery") {
    // The code is derived here from the server secret; the queue row holds only a non-secret nonce.
    const expiresAtMs = Number(value(payload, "expiresAtMs"));
    const link = recoveryEmailLink(appOrigin(), reference, recoveryCode(reference, value(payload, "nonce"), expiresAtMs));
    const subject = configuredSubject || "Your Amaana Foundation acknowledgement link";
    return {
      subject,
      text: `Assalamu alaikum,

You asked for a new link to your donation acknowledgement (reference ${reference}). Open it within 30 minutes; it works once: ${link}

If you did not ask, ignore this message and nothing changes. This is an acknowledgement, not an 80G tax certificate.

JazakAllah khair,
Amaana Foundation`,
      html: wrap(`<p>You asked for a new link to your donation acknowledgement (reference <strong>${safeReference}</strong>).</p><p><a href="${escapeHtml(link)}">Open my acknowledgement link</a> (valid for 30 minutes, works once).</p><p>If you did not ask, ignore this message and nothing changes. This is an acknowledgement, not an 80G tax certificate.</p>`),
    };
  }

  if (templateKey === "donation-acknowledgement") {
    const intent = value(payload, "givingIntent");
    const intentLabel = intent ? donationIntentLabel(intent) : "";
    const intentText = intentLabel ? ` Giving intention: ${intentLabel}.` : "";
    const intentHtml = intentLabel ? `<p><strong>Giving intention:</strong> ${escapeHtml(intentLabel)}</p>` : "";
    const subject = configuredSubject || "Thank you for supporting an Amaana Foundation appeal";
    return { subject, text: `Assalamu alaikum,\n\nThank you for your donation. Reference: ${reference}.${intentText} This is a normal donation acknowledgement and not an 80G tax certificate.\n\nJazakAllah khair,\nAmaana Foundation`, html: wrap(`<p>Thank you for your donation to Amaana Foundation.</p><p><strong>Donation reference:</strong> ${safeReference}</p>${intentHtml}<p>This is a normal donation acknowledgement and is not an 80G tax certificate.</p>`) };
  }

  if (templateKey === "operational-email-acceptance") {
    const subject = configuredSubject || "Amaana Foundation transactional email acceptance";
    return {
      subject,
      text: "Assalamu alaikum,\n\nThis is Amaana Foundation's controlled transactional-email acceptance message. It contains no donor, beneficiary, payment or assistance-case data. If you received this message once, the production delivery path reached the authorised staff recipient successfully.\n\nJazakAllah khair,\nAmaana Foundation",
      html: wrap("<p>This is Amaana Foundation's controlled transactional-email acceptance message.</p><p>It contains no donor, beneficiary, payment or assistance-case data.</p><p>If you received this message once, the production delivery path reached the authorised staff recipient successfully.</p>"),
    };
  }

  if (templateKey === "donation-refund-processed") {
    const refundAmount = value(payload, "refundAmount");
    const refundState = value(payload, "refundState") || "refund";
    const subject = configuredSubject || "Amaana Foundation donation refund processed";
    return {
      subject,
      text: `Assalamu alaikum,\n\nA ${refundState} of ${refundAmount} has been processed for donation reference ${reference}. Please allow your bank/payment provider's normal settlement time for the credit to appear.\n\nJazakAllah khair,\nAmaana Foundation`,
      html: wrap(`<p>A <strong>${escapeHtml(refundState)}</strong> of <strong>${escapeHtml(refundAmount)}</strong> has been processed for donation reference <strong>${safeReference}</strong>.</p><p>Please allow your bank or payment provider's normal settlement time for the credit to appear.</p>`),
    };
  }

  throw new Error(`Unsupported notification template: ${templateKey}`);
}
