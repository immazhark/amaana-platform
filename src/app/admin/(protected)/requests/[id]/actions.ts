"use server";

import {
  AppealCategory,
  AssistanceStatus,
  AssistanceVerificationDecision,
  ConfidentialityLevel,
  ConsentDecision,
  NotificationChannel,
  ZakatReviewStatus,
} from "@prisma/client";
import { capacityUsed } from "@/lib/assistance-capacity";
import { INDIVIDUAL_CASE_ANNUAL_CAPACITY } from "@/lib/assistance-policy";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { assistanceActionReturnHref, assistanceCaseHref } from "@/lib/assistance-queue-navigation";
import {
  ASSISTANCE_CONFIDENTIALITY_LEVELS,
  ASSISTANCE_CONSENT_DECISIONS,
  ASSISTANCE_INTERNAL_NOTES_MAX_LENGTH,
  ASSISTANCE_OTHER_FUNDING_NOTES_MAX_LENGTH,
  ASSISTANCE_PAYMENT_DESTINATION_MAX_LENGTH,
  ASSISTANCE_VERIFICATION_DECISIONS,
  ASSISTANCE_VERIFICATION_SUMMARY_MAX_LENGTH,
  ASSISTANCE_ZAKAT_STATUSES,
  canApproveAssistanceRequest,
  getPublicAppealVerificationIssues,
  isManualAssistanceStatusAllowed,
} from "@/lib/assistance";
import { hasPermission, requirePermission } from "@/lib/auth";
import { parsePositiveRupeeAmount } from "@/lib/amount-entry";
import { ApplicantMessageError, normalizeApplicantMessage } from "@/lib/assistance-applicant-message";
import { prisma } from "@/lib/prisma";
import { withSerializableTransactionRetry } from "@/lib/prisma-transaction";

const statuses = new Set(Object.values(AssistanceStatus));
const verificationDecisions = new Set<string>(ASSISTANCE_VERIFICATION_DECISIONS);
const consentDecisions = new Set<string>(ASSISTANCE_CONSENT_DECISIONS);
const zakatStatuses = new Set<string>(ASSISTANCE_ZAKAT_STATUSES);
const confidentialityLevels = new Set<string>(ASSISTANCE_CONFIDENTIALITY_LEVELS);

function optionalPositiveAmount(value: FormDataEntryValue | null, field: string) {
  return parsePositiveRupeeAmount(String(value ?? ""), field, { optional: true });
}

function requiredEnum<T extends string>(value: FormDataEntryValue | null, allowed: Set<string>, field: string) {
  const candidate = String(value ?? "");
  if (!allowed.has(candidate)) throw new Error(`Invalid ${field}`);
  return candidate as T;
}

function getGeneralVerificationIssues(input: {
  needConfirmed: boolean;
  evidenceReviewed: boolean;
  verifiedNeedAmount: number | null;
  paymentDestination: string;
  otherFundingChecked: boolean;
  verificationSummary: string;
  decision: AssistanceVerificationDecision;
  zakatStatus: ZakatReviewStatus;
}) {
  const issues: string[] = [];
  if (!input.needConfirmed) issues.push("Need must be confirmed.");
  if (!input.evidenceReviewed) issues.push("Supporting evidence must be reviewed.");
  if (!input.verifiedNeedAmount) issues.push("Verified need amount must be recorded.");
  if (!input.paymentDestination) issues.push("Payment destination must be confirmed.");
  if (!input.otherFundingChecked) issues.push("Other funding or duplicate fundraising must be checked.");
  if (!input.verificationSummary) issues.push("Verification summary is required.");
  if (input.decision === AssistanceVerificationDecision.PENDING) issues.push("A verification decision is required.");
  if (input.zakatStatus === ZakatReviewStatus.UNREVIEWED) issues.push("Zakat review must be recorded as eligible, not eligible, or not applicable.");
  return issues;
}

export async function saveVerification(formData: FormData) {
  const user = await requirePermission("assistance.update");
  const id = String(formData.get("id") ?? "");
  const expectedRequestUpdatedAtRaw = String(formData.get("expectedRequestUpdatedAt") ?? "");
  const expectedRequestUpdatedAt = new Date(expectedRequestUpdatedAtRaw);
  if (!expectedRequestUpdatedAtRaw || Number.isNaN(expectedRequestUpdatedAt.getTime())) throw new Error("Request edit version is missing or invalid. Refresh before saving verification.");
  const expectedVerificationUpdatedAtRaw = String(formData.get("expectedVerificationUpdatedAt") ?? "");
  const expectedVerificationUpdatedAt = expectedVerificationUpdatedAtRaw ? new Date(expectedVerificationUpdatedAtRaw) : null;
  if (expectedVerificationUpdatedAtRaw && Number.isNaN(expectedVerificationUpdatedAt!.getTime())) throw new Error("Verification edit version is invalid. Refresh before saving.");
  const request = await prisma.assistanceRequest.findUniqueOrThrow({
    where: { id },
    select: { id: true, appealId: true, status: true, verification: true },
  });
  if (request.appealId || request.status === AssistanceStatus.CONVERTED_TO_APPEAL) throw new Error("Verification is locked after conversion to an appeal");
  if ([AssistanceStatus.APPROVED, AssistanceStatus.REJECTED, AssistanceStatus.CLOSED].includes(request.status as never)) throw new Error("Reopen this request before changing its completed verification.");

  const needConfirmed = formData.get("needConfirmed") === "on";
  const evidenceReviewed = formData.get("evidenceReviewed") === "on";
  const otherFundingChecked = formData.get("otherFundingChecked") === "on";
  const verifiedNeedAmount = optionalPositiveAmount(formData.get("verifiedNeedAmount"), "Verified need amount");
  const approvedPublicTarget = optionalPositiveAmount(formData.get("approvedPublicTarget"), "Approved public target");
  const paymentDestination = String(formData.get("paymentDestination") ?? "").trim();
  const otherFundingNotes = String(formData.get("otherFundingNotes") ?? "").trim();
  const verificationSummary = String(formData.get("verificationSummary") ?? "").trim();
  const decision = requiredEnum<AssistanceVerificationDecision>(formData.get("decision"), verificationDecisions, "verification decision");
  const confidentialityLevel = requiredEnum<ConfidentialityLevel>(formData.get("confidentialityLevel"), confidentialityLevels, "confidentiality level");
  const publicNameConsent = requiredEnum<ConsentDecision>(formData.get("publicNameConsent"), consentDecisions, "public-name consent");
  const photoConsent = requiredEnum<ConsentDecision>(formData.get("photoConsent"), consentDecisions, "photo consent");
  const medicalDetailsConsent = requiredEnum<ConsentDecision>(formData.get("medicalDetailsConsent"), consentDecisions, "medical-details consent");
  const institutionNameConsent = requiredEnum<ConsentDecision>(formData.get("institutionNameConsent"), consentDecisions, "institution-name consent");
  const archiveConsent = requiredEnum<ConsentDecision>(formData.get("archiveConsent"), consentDecisions, "archive consent");
  const zakatStatus = requiredEnum<ZakatReviewStatus>(formData.get("zakatStatus"), zakatStatuses, "Zakat review status");
  const markComplete = formData.get("markComplete") === "on";

  if (paymentDestination.length > ASSISTANCE_PAYMENT_DESTINATION_MAX_LENGTH) throw new Error("Payment destination is too long");
  if (otherFundingNotes.length > ASSISTANCE_OTHER_FUNDING_NOTES_MAX_LENGTH) throw new Error("Other-funding notes are too long");
  if (verificationSummary.length > ASSISTANCE_VERIFICATION_SUMMARY_MAX_LENGTH) throw new Error("Verification summary is too long");
  if (approvedPublicTarget && verifiedNeedAmount && approvedPublicTarget > verifiedNeedAmount) throw new Error("Approved public target cannot exceed the verified need amount");
  if (decision !== AssistanceVerificationDecision.APPROVED_PUBLIC && approvedPublicTarget) throw new Error("A public fundraising target can only be stored for an approved public appeal");
  // Declining a request is the dedicated Reject request path. An existing declined verification (written by that path) can
  // still be saved, but no new decline is made here.
  const alreadyDeclined = request.verification?.decision === AssistanceVerificationDecision.DECLINED;
  if (decision === AssistanceVerificationDecision.DECLINED && !alreadyDeclined) throw new Error("To decline a request, use Reject request.");

  if (markComplete) {
    if (!hasPermission(user, "assistance.approve")) throw new Error("Approval permission is required to complete verification");
    // A declined decision certifies no positive check, so it is not held to the approval checklist.
    const generalIssues = decision === AssistanceVerificationDecision.DECLINED
      ? []
      : getGeneralVerificationIssues({ needConfirmed, evidenceReviewed, verifiedNeedAmount, paymentDestination, otherFundingChecked, verificationSummary, decision, zakatStatus });
    if (generalIssues.length) throw new Error(generalIssues.join(" "));
    if (decision === AssistanceVerificationDecision.APPROVED_PUBLIC) {
      const publicIssues = getPublicAppealVerificationIssues({
        needConfirmed,
        evidenceReviewed,
        verifiedNeedAmount,
        approvedPublicTarget,
        paymentDestination,
        otherFundingChecked,
        verificationSummary,
        decision,
        publicNameConsent,
        photoConsent,
        medicalDetailsConsent,
        institutionNameConsent,
        archiveConsent,
        zakatStatus,
        completedAt: new Date(),
      });
      if (publicIssues.length) throw new Error(publicIssues.join(" "));
    }
  } else if (request.verification?.completedAt && !hasPermission(user, "assistance.approve")) {
    throw new Error("Approval permission is required to reopen a completed verification");
  }

  const completedAt = markComplete ? (request.verification?.completedAt ?? new Date()) : null;
  const reviewedById = markComplete ? user.id : null;
  await withSerializableTransactionRetry(async tx => {
    const stillEditable = await tx.assistanceRequest.findFirst({
      where: { id, appealId: null, status: { in: [AssistanceStatus.SUBMITTED, AssistanceStatus.DOCUMENTS_REQUESTED, AssistanceStatus.UNDER_VERIFICATION] } },
      select: { id: true, updatedAt: true, verification: { select: { updatedAt: true } } },
    });
    if (!stillEditable) {
      throw new Error("Verification was locked because this request was converted while you were reviewing it. Refresh before saving.");
    }
    if (stillEditable.updatedAt.getTime() !== expectedRequestUpdatedAt.getTime()) {
      throw new Error("This request changed while you were reviewing it. Refresh before saving verification.");
    }
    const currentVerificationUpdatedAt = stillEditable.verification?.updatedAt ?? null;
    if (
      (currentVerificationUpdatedAt === null) !== (expectedVerificationUpdatedAt === null) ||
      (currentVerificationUpdatedAt && expectedVerificationUpdatedAt &&
        currentVerificationUpdatedAt.getTime() !== expectedVerificationUpdatedAt.getTime())
    ) {
      throw new Error("Verification changed while you were reviewing it. Refresh before saving.");
    }
    await tx.assistanceVerification.upsert({
      where: { assistanceRequestId: id },
      create: {
        assistanceRequestId: id,
        needConfirmed,
        evidenceReviewed,
        verifiedNeedAmount,
        approvedPublicTarget,
        paymentDestination: paymentDestination || null,
        otherFundingChecked,
        otherFundingNotes: otherFundingNotes || null,
        verificationSummary: verificationSummary || null,
        decision,
        confidentialityLevel,
        publicNameConsent,
        photoConsent,
        medicalDetailsConsent,
        institutionNameConsent,
        archiveConsent,
        zakatStatus,
        completedAt,
        reviewedById,
      },
      update: {
        needConfirmed,
        evidenceReviewed,
        verifiedNeedAmount,
        approvedPublicTarget,
        paymentDestination: paymentDestination || null,
        otherFundingChecked,
        otherFundingNotes: otherFundingNotes || null,
        verificationSummary: verificationSummary || null,
        decision,
        confidentialityLevel,
        publicNameConsent,
        photoConsent,
        medicalDetailsConsent,
        institutionNameConsent,
        archiveConsent,
        zakatStatus,
        completedAt,
        reviewedById,
      },
    });
    await tx.auditEvent.create({
      data: {
        actorId: user.id,
        action: markComplete ? "assistance.verification_completed" : "assistance.verification_saved",
        entityType: "AssistanceRequest",
        entityId: id,
        metadata: { decision, completed: markComplete, confidentialityLevel, zakatStatus },
      },
    });
  });
  revalidatePath(`/admin/requests/${id}`);
  revalidatePath("/admin");
}

export async function updateRequest(formData: FormData) {
  const user = await requirePermission("assistance.update");
  const id = String(formData.get("id"));
  const expectedUpdatedAtRaw = String(formData.get("expectedUpdatedAt") ?? "");
  const expectedUpdatedAt = new Date(expectedUpdatedAtRaw);
  if (!expectedUpdatedAtRaw || Number.isNaN(expectedUpdatedAt.getTime())) throw new Error("Request edit version is missing or invalid. Refresh before saving.");
  const status = String(formData.get("status")) as AssistanceStatus;
  const internalNotes = String(formData.get("internalNotes") ?? "").trim();
  if (!statuses.has(status)) throw new Error("Invalid status");
  if (internalNotes.length > ASSISTANCE_INTERNAL_NOTES_MAX_LENGTH) throw new Error("Internal notes are too long");
  // Only the Review form carries this field; other forms that post here leave an existing message untouched.
  const messageSubmitted = formData.has("applicantMessage");
  const nextMessage = messageSubmitted ? normalizeApplicantMessage(formData.get("applicantMessage")) : null;
  const previous = await prisma.assistanceRequest.findUniqueOrThrow({
    where: { id },
    select: { id: true, status: true, applicantMessage: true, appealId: true, email: true, referenceNumber: true, updatedAt: true, verification: { select: { decision: true, completedAt: true } } },
  });
  if (!isManualAssistanceStatusAllowed(previous.status, status, Boolean(previous.appealId))) throw new Error("This status can only be changed by the linked appeal workflow");
  // Rejection has one route: the dedicated Reject request form. A note-only save on an already rejected request is fine.
  if (status === AssistanceStatus.DOCUMENTS_REQUESTED && internalNotes.length < 10) throw new Error("List the specific missing items in internal notes before requesting more information.");
  if (status === AssistanceStatus.REJECTED && previous.status !== status) throw new Error("Use Reject request to reject this request.");
  if (status === AssistanceStatus.APPROVED && previous.status !== status && !hasPermission(user, "assistance.approve")) throw new Error("Approval permission is required");
  if (status === AssistanceStatus.APPROVED && previous.status !== status && !canApproveAssistanceRequest(previous.verification)) throw new Error("Complete verification with an approved decision before marking this request approved");

  const messageChanged = messageSubmitted && nextMessage !== previous.applicantMessage;
  await withSerializableTransactionRetry(async tx => {
    const current = await tx.assistanceRequest.findUniqueOrThrow({
      where: { id },
      select: {
        status: true,
        appealId: true,
        updatedAt: true,
        acceptedAt: true,
        verification: { select: { decision: true, completedAt: true } },
      },
    });
    if (
      current.status !== previous.status ||
      current.appealId !== previous.appealId ||
      current.updatedAt.getTime() !== expectedUpdatedAt.getTime()
    ) {
      throw new Error("This request changed while you were reviewing it. Refresh before saving.");
    }
    if (status === AssistanceStatus.APPROVED && previous.status !== status && !canApproveAssistanceRequest(current.verification)) {
      throw new Error("Verification changed while you were reviewing it. Refresh and confirm the approved verification before saving.");
    }

    // Taking a case up counts against the annual capacity on every route, not only the Approve form. A case that is already
    // accepted keeps its original acceptance time.
    const accepting = status === AssistanceStatus.APPROVED && previous.status !== status;
    if (accepting && (await capacityUsed(tx)) >= INDIVIDUAL_CASE_ANNUAL_CAPACITY) {
      throw new Error("This year's planning limit of individual cases has been reached. Use the Approve form to accept this case with a capacity exception.");
    }
    const updated = await tx.assistanceRequest.updateMany({
      where: {
        id,
        status: previous.status,
        ...(previous.appealId ? { appealId: previous.appealId } : { appealId: null }),
        updatedAt: expectedUpdatedAt,
      },
      data: { status, internalNotes: internalNotes || null, ...(accepting ? { acceptedAt: current.acceptedAt ?? new Date() } : {}), ...(messageChanged ? { applicantMessage: nextMessage, applicantMessageAt: nextMessage ? new Date() : null } : {}) },
    });
    if (updated.count !== 1) {
      throw new Error("This request changed while you were reviewing it. Refresh before saving.");
    }
    await tx.auditEvent.create({ data: { actorId: user.id, action: "assistance.updated", entityType: "AssistanceRequest", entityId: id, metadata: { previousStatus: previous.status, status, ...(messageChanged ? { applicantMessage: nextMessage ? "set" : "cleared" } : {}) } } });
    // The text is never copied into an audit row or an email; the email only points to the private tracking page.
    if (messageChanged && nextMessage && previous.status === status && previous.email) {
      await tx.notification.create({ data: { channel: NotificationChannel.EMAIL, recipient: previous.email, templateKey: "assistance-message-available", subject: "There is an update on your Amaana request", payload: { referenceNumber: previous.referenceNumber }, assistanceRequestId: id } });
    }
    if (previous.status !== status && previous.email) {
      await tx.notification.create({ data: { channel: NotificationChannel.EMAIL, recipient: previous.email, templateKey: "assistance-status-updated", subject: "Your Amaana request status was updated", payload: { referenceNumber: previous.referenceNumber, status }, assistanceRequestId: id } });
    }
  });
  revalidatePath(`/admin/requests/${id}`);
  revalidatePath("/admin");
}

export async function assignRequest(formData: FormData) {
  const user = await requirePermission("assistance.assign");
  const id = String(formData.get("id"));
  const assignedToId = String(formData.get("assignedToId") || "");
  const expectedUpdatedAtRaw = String(formData.get("expectedUpdatedAt") ?? "");
  const expectedUpdatedAt = new Date(expectedUpdatedAtRaw);
  if (!expectedUpdatedAtRaw || Number.isNaN(expectedUpdatedAt.getTime())) throw new Error("Assignment version is missing or invalid. Refresh before assigning.");
  await withSerializableTransactionRetry(async tx => {
    if (assignedToId) {
      const eligibleAssignee = await tx.user.findFirst({
        where: {
          id: assignedToId,
          status: "ACTIVE",
          roles: { some: { role: { permissions: { some: { permission: { key: "assistance.view" } } } } } },
        },
        select: { id: true },
      });
      if (!eligibleAssignee) throw new Error("The selected staff member cannot access assistance requests");
    }

    const request = await tx.assistanceRequest.findUniqueOrThrow({
      where: { id },
      select: { assignedToId: true, updatedAt: true },
    });
    if (request.updatedAt.getTime() !== expectedUpdatedAt.getTime()) {
      throw new Error("This request changed while you were reviewing it. Refresh before assigning.");
    }
    const claimed = await tx.assistanceRequest.updateMany({
      where: { id, updatedAt: expectedUpdatedAt },
      data: { assignedToId: assignedToId || null },
    });
    if (claimed.count !== 1) throw new Error("This request changed while you were reviewing it. Refresh before assigning.");
    await tx.auditEvent.create({
      data: {
        actorId: user.id,
        action: "assistance.assigned",
        entityType: "AssistanceRequest",
        entityId: id,
        metadata: { previousAssignedToId: request.assignedToId, assignedToId: assignedToId || null },
      },
    });
  });
  revalidatePath(`/admin/requests/${id}`);
  revalidatePath("/admin");
}

export async function convertToAppeal(formData: FormData) {
  const user = await requirePermission("appeal.create");
  if (!hasPermission(user, "assistance.view") || !hasPermission(user, "assistance.update")) redirect("/admin/forbidden");
  const id = String(formData.get("id"));
  const expectedUpdatedAtRaw = String(formData.get("expectedUpdatedAt") ?? "");
  const expectedUpdatedAt = new Date(expectedUpdatedAtRaw);
  if (!expectedUpdatedAtRaw || Number.isNaN(expectedUpdatedAt.getTime())) throw new Error("Conversion version is missing or invalid. Refresh before creating the appeal.");
  const expectedVerificationUpdatedAtRaw = String(formData.get("expectedVerificationUpdatedAt") ?? "");
  const expectedVerificationUpdatedAt = new Date(expectedVerificationUpdatedAtRaw);
  if (!expectedVerificationUpdatedAtRaw || Number.isNaN(expectedVerificationUpdatedAt.getTime())) throw new Error("Verification version is missing or invalid. Refresh before creating the appeal.");
  const title = String(formData.get("title") ?? "").trim();
  const publicSummary = String(formData.get("publicSummary") ?? "").trim();
  const publicStory = String(formData.get("publicStory") ?? "").trim();
  if (title.length < 8 || publicSummary.length < 20 || publicStory.length < 40) throw new Error("A public title, privacy-safe summary and privacy-safe story are required");

  await withSerializableTransactionRetry(async tx => {
    const request = await tx.assistanceRequest.findUniqueOrThrow({ where: { id }, include: { verification: true } });
    if (request.status !== AssistanceStatus.APPROVED || request.appealId) throw new Error("Only approved, unconverted requests can become appeals");
    if (request.updatedAt.getTime() !== expectedUpdatedAt.getTime()) throw new Error("This request changed while you were reviewing it. Refresh before creating the appeal.");
    if (!request.verification?.completedAt || !request.verification.reviewedById) throw new Error("Verification must be completed by an authorised reviewer before appeal conversion");
    if (request.verification.updatedAt.getTime() !== expectedVerificationUpdatedAt.getTime()) throw new Error("Verification changed while you were reviewing it. Refresh before creating the appeal.");
    const verificationIssues = getPublicAppealVerificationIssues(request.verification);
    if (verificationIssues.length) throw new Error(`Public appeal verification is incomplete: ${verificationIssues.join(" ")}`);
    const goalAmount = request.verification.approvedPublicTarget!.toNumber();
    const slug = `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60)}-${Date.now().toString(36)}`;

    const claimed = await tx.assistanceRequest.updateMany({
      where: { id, status: AssistanceStatus.APPROVED, appealId: null, updatedAt: expectedUpdatedAt },
      data: { status: AssistanceStatus.CONVERTED_TO_APPEAL },
    });
    if (claimed.count !== 1) throw new Error("This request was changed or converted by another admin. Refresh before trying again.");

    const appeal = await tx.appeal.create({
      data: {
        slug,
        title,
        summary: publicSummary,
        story: publicStory,
        category: request.category as AppealCategory,
        beneficiaryName: request.applicantName,
        beneficiaryLocation: null,
        goalAmount,
        createdById: user.id,
        assistanceRequest: { connect: { id } },
      },
    });
    await tx.auditEvent.create({
      data: {
        actorId: user.id,
        action: "appeal.created_from_assistance",
        entityType: "Appeal",
        entityId: appeal.id,
        metadata: { assistanceRequestId: id, verificationId: request.verification.id, approvedPublicTarget: goalAmount },
      },
    });
    if (request.email) {
      await tx.notification.create({ data: { channel: NotificationChannel.EMAIL, recipient: request.email, templateKey: "assistance-status-updated", subject: "Your Amaana request status was updated", payload: { referenceNumber: request.referenceNumber, status: AssistanceStatus.CONVERTED_TO_APPEAL }, assistanceRequestId: id } });
    }
  });
  redirect(assistanceActionReturnHref(assistanceCaseHref(id, {}), formData));
}

export type AdminActionFeedback = {
  kind: "idle" | "error" | "success";
  message: string;
};

// These errors arise from deterministic, user-correctable form rules. Do not
// return raw database, network, auth or unexpected exception text to clients.
const safeReviewFeedbackPrefixes = [
  "Complete verification with an approved decision before marking this request approved",
  "This year's planning limit of individual cases has been reached.",
  "Use Reject request to reject this request.",
  "To decline a request, use Reject request.",
  "Verification summary is required.",
  "Need must be confirmed.",
  "Supporting evidence must be reviewed.",
  "Verified need amount must be recorded.",
  "Payment destination must be confirmed.",
  "Other funding or duplicate fundraising must be checked.",
  "A verification decision is required.",
  "Zakat review must be recorded as eligible, not eligible, or not applicable.",
  "Verification decision must approve a public appeal.",
  "Approved public target must be recorded.",
  "Public-name consent must be resolved.",
  "Photo/media consent must be resolved",
  "Medical-detail disclosure consent must be resolved",
  "Institution/hospital naming consent must be resolved",
  "Public archive consent must be resolved.",
  "Verification must be formally completed.",
  "Request edit version is missing or invalid.",
  "Verification edit version is invalid.",
  "Verification changed while you were reviewing it.",
  "This request changed while you were reviewing it.",
  "Verification was locked because this request was converted",
  "Verification is locked after conversion to an appeal",
  "Reopen this request before changing its completed verification.",
  "Approval permission is required to complete verification",
  "Approval permission is required to reopen a completed verification",
  "Approval permission is required",
  "A public fundraising target can only be stored for an approved public appeal",
  "Approved public target cannot exceed the verified need amount",
  "Invalid verification decision",
  "Invalid confidentiality level",
  "Invalid public-name consent",
  "Invalid photo consent",
  "Invalid medical-details consent",
  "Invalid institution-name consent",
  "Invalid archive consent",
  "Invalid Zakat review status",
  "Invalid status",
  "Internal notes are too long",
  "The message to the applicant",
  "Do not put links, email addresses or web addresses in the message to the applicant.",
  "List the specific missing items in internal notes before requesting more information.",
  "Verification summary is too long",
  "Other-funding notes are too long",
  "Payment destination is too long",
  "Verified need amount must be a positive",
  "Approved public target must be a positive",
  "This status can only be changed by the linked appeal workflow",
] as const;

function recoverableReviewMessage(error: unknown): string | null {
  if (!(error instanceof Error)) return null;
  if (error instanceof ApplicantMessageError) return error.message;
  const message = error.message;
  if (!message || message.length > 1_200 || /[<>\\\r\n]/.test(message)) return null;
  return safeReviewFeedbackPrefixes.some(prefix => message.startsWith(prefix)) ? message : null;
}

export async function saveVerificationWithFeedback(
  _previous: AdminActionFeedback, data: FormData,
): Promise<AdminActionFeedback> {
  // An exported server action authenticates independently, even when delegating.
  await requirePermission("assistance.update");
  try {
    await saveVerification(data);
    return { kind: "success", message: "Verification saved. Review the current status before continuing." };
  } catch (error) {
    const message = recoverableReviewMessage(error);
    if (message === null) throw error;
    return { kind: "error", message };
  }
}

export async function updateRequestWithFeedback(
  _previous: AdminActionFeedback, data: FormData,
): Promise<AdminActionFeedback> {
  await requirePermission("assistance.update");
  try {
    await updateRequest(data);
    return { kind: "success", message: "Request changes saved." };
  } catch (error) {
    const message = recoverableReviewMessage(error);
    if (message === null) throw error;
    return { kind: "error", message };
  }
}
