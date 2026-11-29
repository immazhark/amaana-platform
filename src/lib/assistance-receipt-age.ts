/** Receipt-age filters use elapsed 24-hour periods, never urgency or SLA rules. */
export const RECEIPT_AGE_OPTIONS = [
  { value: "under-7", label: "Under 7 days" },
  { value: "7-to-29", label: "7–29 days" },
  { value: "30-plus", label: "30 days or more" },
] as const;
export type ReceiptAge = typeof RECEIPT_AGE_OPTIONS[number]["value"];

export function assistanceReceiptAge(raw: unknown): ReceiptAge | undefined {
  return RECEIPT_AGE_OPTIONS.find(option => option.value === raw)?.value;
}

/** One clock for all selected query boundaries in a render. Future dates do not
 * enter any age bucket. The unfiltered queue still exposes them for review. */
export function receiptAgeWhere(age: ReceiptAge | undefined, now: Date): { createdAt?: { gt?: Date; lte: Date } } {
  if (age === undefined) return {};
  const current = now.getTime();
  if (!Number.isFinite(current)) throw new RangeError("Invalid receipt-age clock");
  const seven = new Date(current - 7 * 86_400_000);
  const thirty = new Date(current - 30 * 86_400_000);
  if (!Number.isFinite(thirty.getTime())) throw new RangeError("Invalid receipt-age clock");
  switch (age) {
    case "under-7": return { createdAt: { gt: seven, lte: new Date(current) } };
    case "7-to-29": return { createdAt: { gt: thirty, lte: seven } };
    case "30-plus": return { createdAt: { lte: thirty } };
    default: throw new RangeError("Invalid receipt-age selection");
  }
}
