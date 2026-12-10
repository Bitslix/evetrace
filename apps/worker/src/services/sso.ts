import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { createRemoteJWKSet, type JWTVerifyGetKey, jwtVerify } from "jose";

/**
 * EVE SSO (OAuth 2.0 authorization code flow), worker side: code and refresh-token grants, access
 * token validation as Fenris Creations documents it, and encryption of the stored refresh tokens. The client
 * secret and the encryption key live only in the worker's environment.
 */

export const SSO_HOST = "https://login.eveonline.com";
/** The only scope EVETrace asks for. */
export const SKILLS_SCOPE = "esi-skills.read_skills.v1";

export interface SsoConfig {
  clientId: string;
  clientSecret: string;
  /** 32 bytes for AES-256-GCM. */
  tokenKey: Buffer;
}

/** The worker's SSO settings, or null when EVE login is not set up (the feature is off). */
export function ssoConfig(env: NodeJS.ProcessEnv = process.env): SsoConfig | null {
  const clientId = env.EVE_SSO_CLIENT_ID?.trim();
  const clientSecret = env.EVE_SSO_CLIENT_SECRET?.trim();
  const key = env.SSO_TOKEN_KEY?.trim();
  if (!clientId || !clientSecret || !key) return null;
  const tokenKey = Buffer.from(key, "base64");
  if (tokenKey.length !== 32) throw new Error("SSO_TOKEN_KEY must be 32 bytes, base64 encoded");
  return { clientId, clientSecret, tokenKey };
}

/** Fenris Creations rejected the code or refresh token: the link is gone (revoked, transferred, expired). */
export class SsoGrantError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SsoGrantError";
  }
}

export interface SsoTokens {
  accessToken: string;
  refreshToken: string;
}

type FetchLike = typeof fetch;

async function tokenRequest(
  cfg: SsoConfig,
  form: Record<string, string>,
  fetchImpl: FetchLike = fetch,
): Promise<SsoTokens> {
  const res = await fetchImpl(`${SSO_HOST}/v2/oauth/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
      "User-Agent": process.env.USER_AGENT ?? "evetrace",
    },
    body: new URLSearchParams(form).toString(),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as {
      error?: string;
      error_description?: string;
    } | null;
    // 400 invalid_grant: the code was used or expired, or the refresh token was revoked.
    if (res.status === 400 || res.status === 401)
      throw new SsoGrantError(body?.error_description ?? body?.error ?? `HTTP ${res.status}`);
    throw new Error(`EVE SSO token endpoint -> HTTP ${res.status}`);
  }
  const json = (await res.json()) as { access_token?: string; refresh_token?: string };
  if (!json.access_token || !json.refresh_token) throw new Error("EVE SSO answered without tokens");
  return { accessToken: json.access_token, refreshToken: json.refresh_token };
}

/** Trade the one-time code from the callback for tokens. */
export function exchangeCode(cfg: SsoConfig, code: string, fetchImpl?: FetchLike): Promise<SsoTokens> {
  return tokenRequest(cfg, { grant_type: "authorization_code", code }, fetchImpl);
}

/** A fresh access token from a stored refresh token; Fenris Creations may rotate the refresh token. */
export function refreshTokens(
  cfg: SsoConfig,
  refreshToken: string,
  fetchImpl?: FetchLike,
): Promise<SsoTokens> {
  return tokenRequest(cfg, { grant_type: "refresh_token", refresh_token: refreshToken }, fetchImpl);
}

let jwks: JWTVerifyGetKey | undefined;
const remoteJwks = () => {
  jwks ??= createRemoteJWKSet(new URL(`${SSO_HOST}/oauth/jwks`));
  return jwks;
};

export interface SsoIdentity {
  characterId: number;
  name: string;
  /** Changes when the character moves to another account. */
  owner: string;
  scopes: string[];
}

/**
 * Validate an access token (a JWT) as Fenris Creations documents it: signature from the published key set,
 * issuer, both audiences (our client id and "EVE Online"), expiry, and our scope. Returns who
 * logged in.
 */
export async function verifyAccessToken(
  token: string,
  clientId: string,
  keys: JWTVerifyGetKey = remoteJwks(),
): Promise<SsoIdentity> {
  const { payload } = await jwtVerify(token, keys, {
    issuer: ["login.eveonline.com", SSO_HOST],
    audience: clientId,
    algorithms: ["RS256"],
  });
  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!aud.includes("EVE Online")) throw new Error("access token: audience EVE Online missing");
  const match = /^CHARACTER:EVE:(\d+)$/.exec(payload.sub ?? "");
  if (!match) throw new Error("access token: subject is not a character");
  const scp = payload.scp;
  const scopes = typeof scp === "string" ? [scp] : Array.isArray(scp) ? scp.map(String) : [];
  if (!scopes.includes(SKILLS_SCOPE)) throw new Error(`access token: scope ${SKILLS_SCOPE} missing`);
  const owner = typeof payload.owner === "string" ? payload.owner : "";
  if (!owner) throw new Error("access token: owner missing");
  return {
    characterId: Number(match[1]),
    name: typeof payload.name === "string" ? payload.name : "",
    owner,
    scopes,
  };
}

/** AES-256-GCM: "v1:" + base64(iv | tag | ciphertext). */
export function encryptToken(plain: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return `v1:${Buffer.concat([iv, cipher.getAuthTag(), ct]).toString("base64")}`;
}

export function decryptToken(stored: string, key: Buffer): string {
  if (!stored.startsWith("v1:")) throw new Error("unknown token format");
  const raw = Buffer.from(stored.slice(3), "base64");
  const decipher = createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
}
