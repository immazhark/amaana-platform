import { NextResponse } from "next/server";
import { z } from "zod";
import { logServerError } from "@/lib/server-log";
import { redeemReceiptRecovery } from "@/lib/receipt-recovery";
import { readRecoveryInput, recoveryHeaders } from "@/lib/receipt-recovery-http";

const schema = z.object({ reference: z.string().trim().min(8).max(80), code: z.string().min(20).max(120) });

export async function POST(request: Request) {
  const input = await readRecoveryInput(request, schema);
  if ("response" in input) return input.response;
  try {
    const path = await redeemReceiptRecovery(input.data);
    if (path) return NextResponse.json({ found: true, path }, { headers: recoveryHeaders });
  } catch (error) {
    logServerError("donation.receipt_recovery_redeem_failed", { errorName: error instanceof Error ? error.name : "unknown" });
  }
  return NextResponse.json({ found: false }, { status: 404, headers: recoveryHeaders });
}
