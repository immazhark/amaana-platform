import type { Prisma } from "@prisma/client";
import { ASSISTANCE_RESIDENCE_VALUES } from "./assistance-policy";

export const ASSISTANCE_QUEUE_LENSES = [
  { value: "residence-unrecorded", label: "Residence missing or unrecognized" },
  { value: "residence-outside", label: "Declared outside the service area" },
  { value: "residence-within", label: "Declared within the service area" },
  { value: "no-documents", label: "No uploaded documents" },
  { value: "no-verification", label: "No saved verification record" },
] as const;

export type AssistanceQueueLens = typeof ASSISTANCE_QUEUE_LENSES[number]["value"];

export function assistanceQueueLens(raw: unknown): AssistanceQueueLens | undefined {
  return typeof raw === "string" ? ASSISTANCE_QUEUE_LENSES.find(lens => lens.value === raw)?.value : undefined;
}

/** Read-only review focus, not eligibility, urgency or a verification decision.
 * An unknown legacy residence must not be silently treated as outside Hyderabad. */
export function assistanceQueueLensWhere(raw: unknown): Prisma.AssistanceRequestWhereInput {
  const [within, outside] = ASSISTANCE_RESIDENCE_VALUES;
  switch (assistanceQueueLens(raw)) {
    case "residence-unrecorded":
      return { OR: [{ beneficiaryResidence: null }, { beneficiaryResidence: { notIn: [within, outside] } }] };
    case "residence-outside": return { beneficiaryResidence: outside };
    case "residence-within": return { beneficiaryResidence: within };
    case "no-documents": return { documents: { none: {} } };
    case "no-verification": return { verification: { is: null } };
    default: return {};
  }
}
