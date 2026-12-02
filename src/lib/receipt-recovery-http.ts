import { NextResponse } from "next/server";
import type { ZodType } from "zod";
import { RequestBodyTooLargeError, readTextBodyWithLimit } from "@/lib/bounded-request-body";
import { enforceAcknowledgementRateLimit, isSameOrigin } from "@/lib/request-security";

export const recoveryHeaders = { "Cache-Control": "no-store, private", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow, noarchive" };
const fail = (status: number, extra: Record<string, string> = {}) => NextResponse.json({ found: false }, { status, headers: { ...recoveryHeaders, ...extra } });

/** Shared gate for both recovery endpoints: same origin, bounded body, valid shape, then the shared receipt allowance. */
export async function readRecoveryInput<T>(request: Request, schema: ZodType<T>): Promise<{ data: T } | { response: NextResponse }> {
  if (!isSameOrigin(request)) return { response: fail(403) };
  let raw: string;
  try {
    raw = await readTextBodyWithLimit(request, 4 * 1024, { timeoutMs: 5_000 });
  } catch (error) {
    return { response: error instanceof RequestBodyTooLargeError ? fail(413) : fail(503, { "Retry-After": "60" }) };
  }
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return { response: fail(404) }; }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return { response: fail(404) };
  if (!(await enforceAcknowledgementRateLimit(request))) return { response: fail(429) };
  return { data: parsed.data };
}
