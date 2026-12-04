import { randomInt } from "node:crypto";

/**
 * Staff-only register of requests to see, correct or erase personal data, and data-protection grievances (AF-CONSENT).
 * The register holds a case reference, a kind, a status, dates and a short staff note. It never holds the requester's name,
 * email, phone or the data in question. DATA_RIGHTS_TARGET_DAYS is an internal response target, not a statement of any
 * legal deadline; confirm statutory timelines with a qualified adviser.
 */
export const DATA_RIGHTS_TARGET_DAYS = 30;
export const DATA_RIGHTS_NOTE_MAX = 500;

export const DATA_RIGHTS_KINDS = ["ACCESS", "CORRECTION", "ERASURE", "GRIEVANCE", "OTHER"] as const;
export const DATA_RIGHTS_STATUSES = ["RECEIVED", "IDENTITY_CHECKED", "IN_PROGRESS", "COMPLETED", "REFUSED"] as const;
export type DataRightsKindValue = typeof DATA_RIGHTS_KINDS[number];
export type DataRightsStatusValue = typeof DATA_RIGHTS_STATUSES[number];

export class DataRightsError extends Error {}

const NEXT: Record<DataRightsStatusValue, readonly DataRightsStatusValue[]> = {
  RECEIVED: ["IDENTITY_CHECKED", "REFUSED"],
  IDENTITY_CHECKED: ["IN_PROGRESS", "COMPLETED", "REFUSED"],
  IN_PROGRESS: ["COMPLETED", "REFUSED"],
  COMPLETED: [],
  REFUSED: [],
};

export const nextDataRightsStatuses = (status: DataRightsStatusValue): readonly DataRightsStatusValue[] => NEXT[status];
export const isClosedStatus = (status: DataRightsStatusValue) => NEXT[status].length === 0;

export function dataRightsDueAt(receivedAt: Date): Date {
  return new Date(receivedAt.getTime() + DATA_RIGHTS_TARGET_DAYS * 24 * 60 * 60 * 1000);
}

export const isOverdue = (request: { status: DataRightsStatusValue; dueAt: Date }, now: Date) =>
  !isClosedStatus(request.status) && request.dueAt.getTime() < now.getTime();

export const createDataRightsReference = (now: Date = new Date()) => `DSR-${now.getUTCFullYear()}-${randomInt(100000, 1000000)}`;

/** Validate staff input for a new case. Only an identifier of the record concerned is accepted, never personal details. */
export function parseNewDataRightsRequest(input: { kind: unknown; relatedReference: unknown; note: unknown }) {
  if (typeof input.kind !== "string" ||
      (input.relatedReference != null && typeof input.relatedReference !== "string") ||
      (input.note != null && typeof input.note !== "string")) {
    throw new DataRightsError("Use text fields for the request kind, reference and note.");
  }
  const kind = input.kind;
  if (!(DATA_RIGHTS_KINDS as readonly string[]).includes(kind)) throw new DataRightsError("Choose the kind of request.");
  const relatedReference = (input.relatedReference ?? "").trim().toUpperCase();
  if (relatedReference && !/^[A-Z0-9][A-Z0-9-]{5,59}$/.test(relatedReference)) {
    throw new DataRightsError("The related reference must be a donation or request reference, such as AFD-2026-12345678.");
  }
  const note = (input.note ?? "").trim();
  if (note.length > DATA_RIGHTS_NOTE_MAX) throw new DataRightsError(`Keep the note to ${DATA_RIGHTS_NOTE_MAX} characters.`);
  if (/[\w.+-]+@[\w-]+\.[\w.-]+/.test(note) || /\+?\d[\d\s-]{8,}\d/.test(note)) {
    throw new DataRightsError("Do not put an email address or phone number in the note. Use the related reference instead.");
  }
  return { kind: kind as DataRightsKindValue, relatedReference: relatedReference || null, note: note || null };
}

export function assertTransition(from: DataRightsStatusValue, to: string): DataRightsStatusValue {
  if (!(DATA_RIGHTS_STATUSES as readonly string[]).includes(to)) throw new DataRightsError("Choose a valid status.");
  if (!NEXT[from].includes(to as DataRightsStatusValue)) throw new DataRightsError("That status change is not allowed from the current status.");
  return to as DataRightsStatusValue;
}
