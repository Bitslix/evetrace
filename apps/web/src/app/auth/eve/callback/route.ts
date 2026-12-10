import { isSsoState } from "@evetrace/shared";
import { type NextRequest, NextResponse } from "next/server";
import { requestSsoVerify } from "@/lib/data/db";
import { SITE_URL } from "@/lib/site-url";
import { SSO_COOKIE, SSO_COOKIE_PATH, safeReturn } from "@/lib/sso";

/** The one-time code from EVE Online: URL-safe and short. */
const CODE = /^[\w.~+/=-]{8,512}$/;

/**
 * GET /auth/eve/callback?code&state: EVE Online sends the pilot back here. Checks the state against
 * the cookie, hands the code to the worker (which trades it for tokens) and sends the pilot to
 * /verify/<state>, which waits for the worker.
 */
export function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const code = params.get("code") ?? "";
  const state = params.get("state") ?? "";
  const [cookieState = "", ...rest] = (request.cookies.get(SSO_COOKIE)?.value ?? "").split(":");
  const back = safeReturn(rest.join(":"));

  const go = (path: string) => {
    const res = NextResponse.redirect(new URL(path, SITE_URL));
    res.headers.set("Cache-Control", "no-store");
    res.cookies.set(SSO_COOKIE, "", { path: SSO_COOKIE_PATH, maxAge: 0 });
    return res;
  };
  const verify = (s: string) => `/verify/${s}?return=${encodeURIComponent(back)}`;

  // Login cancelled at EVE Online: back to where the pilot came from.
  if (!code) return go(back);
  // Expired cookie, another browser, or a forged link: nothing is queued.
  if (!isSsoState(state) || state !== cookieState || !CODE.test(code)) return go(verify("expired"));
  requestSsoVerify(code, state);
  return go(verify(state));
}
