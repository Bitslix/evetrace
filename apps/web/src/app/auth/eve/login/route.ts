import { randomBytes } from "node:crypto";
import { type NextRequest, NextResponse } from "next/server";
import { SITE_URL } from "@/lib/site-url";
import {
  SSO_AUTHORIZE_URL,
  SSO_CALLBACK,
  SSO_COOKIE,
  SSO_COOKIE_PATH,
  SSO_SCOPE,
  safeReturn,
  ssoClientId,
} from "@/lib/sso";

/**
 * GET /auth/eve/login?return=/character/<id>: start "Verify me". Sends the pilot to EVE Online's
 * login with a random state, which a short-lived cookie also holds, so the callback can tell its
 * own login from a forged one.
 */
export function GET(request: NextRequest) {
  const back = safeReturn(request.nextUrl.searchParams.get("return"));
  const clientId = ssoClientId();
  if (!clientId) return NextResponse.redirect(new URL(back, SITE_URL));

  const state = randomBytes(24).toString("base64url");
  const url = new URL(SSO_AUTHORIZE_URL);
  url.search = new URLSearchParams({
    response_type: "code",
    redirect_uri: SSO_CALLBACK,
    client_id: clientId,
    scope: SSO_SCOPE,
    state,
  }).toString();
  const res = NextResponse.redirect(url);
  res.headers.set("Cache-Control", "no-store");
  res.cookies.set(SSO_COOKIE, `${state}:${back}`, {
    path: SSO_COOKIE_PATH,
    httpOnly: true,
    secure: SITE_URL.startsWith("https:"),
    sameSite: "lax",
    maxAge: 600,
  });
  return res;
}
