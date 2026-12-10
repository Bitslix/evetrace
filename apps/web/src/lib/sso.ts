import "server-only";
import { SITE_URL } from "@/lib/site-url";

/**
 * EVE SSO ("Verify me"), web side: only the public client id lives here. The code exchange, the
 * client secret and the tokens stay in the worker.
 */

export const SSO_AUTHORIZE_URL = "https://login.eveonline.com/v2/oauth/authorize";
export const SSO_SCOPE = "esi-skills.read_skills.v1";
export const SSO_CALLBACK = `${SITE_URL}/auth/eve/callback`;
/** Holds `<state>:<return path>` between the login redirect and the callback. */
export const SSO_COOKIE = "eve_sso";
export const SSO_COOKIE_PATH = "/auth/eve";

/** The registered application's client id, or null when EVE login is not set up. */
export function ssoClientId(): string | null {
  return process.env.EVE_SSO_CLIENT_ID?.trim() || null;
}

/** A path on this site to come back to; anything else (other hosts, odd input) becomes "/". */
export function safeReturn(path: string | null | undefined): string {
  if (!path || path.length > 200 || !path.startsWith("/") || path.startsWith("//") || /[\\\s]/.test(path))
    return "/";
  return path;
}
