import { NextResponse } from "next/server";
import { z } from "zod";
import { logServerError } from "@/lib/server-log";
import { requestReceiptRecovery } from "@/lib/receipt-recovery";
import { readRecoveryInput, recoveryHeaders } from "@/lib/receipt-recovery-http";

const schema = z.object({ reference: z.string().trim().min(8).max(80), email: z.string().trim().toLowerCase().email().max(254) });

/** The answer is identical whether or not a donation matched, so this cannot be used to learn who donated. */
export async function POST(request: Request) {
  const input = await readRecoveryInput(request, schema);
  if ("response" in input) return input.response;
  try {
    await requestReceiptRecovery(input.data);
  } catch (error) {
    logServerError("donation.receipt_recovery_request_failed", { errorName: error instanceof Error ? error.name : "unknown" });
  }
  return NextResponse.json({ ok: true }, { headers: recoveryHeaders });
}
