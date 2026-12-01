import { NextResponse, type NextRequest } from "next/server";
import { buildNoncePolicy, parseTrialMode, pathInTrialScope } from "@/lib/csp-nonce-trial";

// Baseline mirrors next.config.ts securityHeaders (a unit test keeps them equal apart from script-src).
const BASELINE = "default-src 'self'; script-src 'self' 'unsafe-inline'; script-src-attr 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data: https://amaanafoundation.org; font-src 'self' data:; connect-src 'self' https://api.razorpay.com; frame-src https://api.razorpay.com https://checkout.razorpay.com; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";

export function proxy(request: NextRequest) {
  const mode = parseTrialMode(process.env.CSP_NONCE_TRIAL);
  if (mode === "off" || !pathInTrialScope(request.nextUrl.pathname, process.env.CSP_NONCE_TRIAL_SCOPE)) return NextResponse.next();

  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const policy = buildNoncePolicy(nonce, BASELINE, {
    strictDynamic: process.env.CSP_NONCE_TRIAL_STRICT_DYNAMIC !== "false",
    dev: process.env.NODE_ENV === "development",
  });
  const header = mode === "enforce" ? "Content-Security-Policy" : "Content-Security-Policy-Report-Only";
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set(header, policy);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set(header, policy);
  return response;
}

// Skip assets and APIs: only HTML documents carry scripts.
export const config = {
  matcher: [{ source: "/((?!api|_next/static|_next/image|hero|brand|programme-artwork|favicon.ico).*)", missing: [{ type: "header", key: "next-router-prefetch" }, { type: "header", key: "purpose", value: "prefetch" }] }],
};
