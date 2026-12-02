import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { hashTrackingToken } from "@/lib/assistance";
import { RequestBodyTooLargeError, readTextBodyWithLimit } from "@/lib/bounded-request-body";
import { prisma } from "@/lib/prisma";
import { enforceTrackingRateLimit, isSameOrigin } from "@/lib/request-security";

const privateHeaders = {
  "Cache-Control": "no-store, private",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
};
const MAX_TRACKING_JSON_BYTES = 8 * 1024;
const schema = z.object({
  reference: z.string().trim().min(1).max(64),
  token: z.string().min(20).max(256),
});

export async function POST(request: Request) {
  try {
    if (!isSameOrigin(request)) {
      return NextResponse.json({ found: false }, { status: 403, headers: privateHeaders });
    }

    try {
      if (!(await enforceTrackingRateLimit(request))) {
        return NextResponse.json({ found: false }, {
          status: 429, headers: { ...privateHeaders, "Retry-After": "3600" },
        });
      }
    } catch {
      return NextResponse.json({ found: false }, {
        status: 503, headers: { ...privateHeaders, "Retry-After": "60" },
      });
    }

    let rawBody: string;
    try {
      rawBody = await readTextBodyWithLimit(request, MAX_TRACKING_JSON_BYTES, { timeoutMs: 5_000 });
    } catch (error) {
      if (error instanceof RequestBodyTooLargeError) {
        return NextResponse.json({ found: false }, { status: 413, headers: privateHeaders });
      }
      // Includes stalled or interrupted transport reads. Never turn an
      // unreadable request into a false claim that the private link is invalid.
      return NextResponse.json({ found: false }, {
        status: 503, headers: { ...privateHeaders, "Retry-After": "60" },
      });
    }

    let body: unknown;
    try {
      body = JSON.parse(rawBody);
    } catch {
      // Complete but malformed credentials are indistinguishable from missing records.
      return NextResponse.json({ found: false }, { headers: privateHeaders });
    }

    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ found: false }, { headers: privateHeaders });
    }

    const candidate = await prisma.assistanceRequest.findUnique({
      where: { referenceNumber: parsed.data.reference },
      select: {
        trackingTokenHash: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        applicantMessage: true,
        applicantMessageAt: true,
      },
    });

    const supplied = Buffer.from(hashTrackingToken(parsed.data.token));
    const expected = Buffer.from(candidate?.trackingTokenHash ?? "0".repeat(64));
    const valid = candidate && supplied.length === expected.length && timingSafeEqual(supplied, expected);

    if (!valid || !candidate) {
      return NextResponse.json({ found: false }, { headers: privateHeaders });
    }

    return NextResponse.json(
      {
        found: true,
        status: candidate.status,
        createdAt: candidate.createdAt.toISOString(),
        updatedAt: candidate.updatedAt.toISOString(),
        // Present only when a reviewer has written one; it is shown on the private page and never emailed.
        ...(candidate.applicantMessage && candidate.applicantMessageAt ? { message: candidate.applicantMessage, messageAt: candidate.applicantMessageAt.toISOString() } : {}),
      },
      { headers: privateHeaders },
    );
  } catch {
    // Do not claim a private link is invalid when the lookup failed.
    // Preserve non-disclosure while allowing the browser to offer safe retry.
    return NextResponse.json({ found: false }, {
      status: 503, headers: { ...privateHeaders, "Retry-After": "60" },
    });
  }
}
