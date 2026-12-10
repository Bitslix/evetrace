import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Db, openDb, runMigrations } from "@evetrace/db";
import type { EsiClient } from "@evetrace/esi";
import { type SsoVerifyResult, ssoVerifyKey } from "@evetrace/shared";
import { exportJWK, generateKeyPair, type JWTPayload, SignJWT } from "jose";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { JobContext } from "./context";
import { ssoVerify, verifiedSkills } from "./jobs/sso-skills";
import { ensureEntities } from "./lib/entities";
import { kvGet } from "./lib/kv";
import { JobQueue } from "./queue";
import { decryptToken, encryptToken, SKILLS_SCOPE, verifyAccessToken } from "./services/sso";

const CLIENT_ID = "test-client";
const KEY = Buffer.alloc(32, 7);
const PILOT = 2116754248;
const OWNER = "owner-hash-1";

let keys: Awaited<ReturnType<typeof generateKeyPair>>;
let jwk: Record<string, unknown>;

beforeAll(async () => {
  keys = await generateKeyPair("RS256");
  jwk = { ...(await exportJWK(keys.publicKey)), kid: "JWT-Signature-Key", alg: "RS256", use: "sig" };
  vi.stubEnv("EVE_SSO_CLIENT_ID", CLIENT_ID);
  vi.stubEnv("EVE_SSO_CLIENT_SECRET", "secret");
  vi.stubEnv("SSO_TOKEN_KEY", KEY.toString("base64"));
});
afterAll(() => vi.unstubAllEnvs());

/** An access token the way Fenris Creations issues one, with fields replaced as a test needs. */
function token(over: JWTPayload = {}, expiresIn: string | number = "20m"): Promise<string> {
  return new SignJWT({
    scp: [SKILLS_SCOPE],
    name: "MrUnluckie Twitch",
    owner: OWNER,
    sub: `CHARACTER:EVE:${PILOT}`,
    aud: [CLIENT_ID, "EVE Online"],
    iss: "https://login.eveonline.com",
    ...over,
  })
    .setProtectedHeader({ alg: "RS256", kid: "JWT-Signature-Key" })
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(keys.privateKey);
}

const getKey = async () => keys.publicKey;

describe("verifyAccessToken", () => {
  it("accepts a token from Fenris Creations and reads the pilot", async () => {
    const who = await verifyAccessToken(await token(), CLIENT_ID, getKey);
    expect(who).toEqual({
      characterId: PILOT,
      name: "MrUnluckie Twitch",
      owner: OWNER,
      scopes: [SKILLS_SCOPE],
    });
  });

  it("accepts a single scope as a string and the legacy issuer", async () => {
    const t = await token({ scp: SKILLS_SCOPE, iss: "login.eveonline.com" });
    expect((await verifyAccessToken(t, CLIENT_ID, getKey)).scopes).toEqual([SKILLS_SCOPE]);
  });

  it.each([
    ["another issuer", { iss: "https://login.example.com" }],
    ["another client", { aud: ["someone-else", "EVE Online"] }],
    ["no EVE Online audience", { aud: [CLIENT_ID] }],
    ["the skills scope missing", { scp: ["esi-mail.read_mail.v1"] }],
    ["a corporation as subject", { sub: "CORPORATION:EVE:98000001" }],
  ])("rejects a token with %s", async (_what, over) => {
    await expect(verifyAccessToken(await token(over), CLIENT_ID, getKey)).rejects.toThrow();
  });

  it("rejects an expired token", async () => {
    const t = await token({}, Math.floor(Date.now() / 1000) - 60);
    await expect(verifyAccessToken(t, CLIENT_ID, getKey)).rejects.toThrow();
  });

  it("rejects a token signed with another key", async () => {
    const other = await generateKeyPair("RS256");
    await expect(verifyAccessToken(await token(), CLIENT_ID, async () => other.publicKey)).rejects.toThrow();
  });
});

describe("token encryption", () => {
  it("round-trips and hides the token", () => {
    const stored = encryptToken("refresh-abc", KEY);
    expect(stored).not.toContain("refresh-abc");
    expect(decryptToken(stored, KEY)).toBe("refresh-abc");
  });

  it("fails on a changed value or another key", () => {
    const stored = encryptToken("refresh-abc", KEY);
    const raw = Buffer.from(stored.slice(3), "base64");
    raw.writeUInt8(raw.readUInt8(raw.length - 1) ^ 1, raw.length - 1);
    expect(() => decryptToken(`v1:${raw.toString("base64")}`, KEY)).toThrow();
    expect(() => decryptToken(stored, Buffer.alloc(32, 8))).toThrow();
  });
});

describe("sso jobs", () => {
  let dir: string;
  let db: Db;
  let ctx: JobContext;
  let sp: number;
  /** What the token endpoint answers next: tokens, or a rejected grant. */
  let grant: { access: string; refresh: string } | "invalid_grant";
  let tokenForms: URLSearchParams[];

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "evetrace-sso-"));
    db = openDb({ url: `file:${join(dir, "test.db")}` });
    runMigrations(db);
    sp = 15_000_000;
    tokenForms = [];
    const esi = {
      characterSkills: async (id: number, access: string) => {
        expect(id).toBe(PILOT);
        expect(access).toMatch(/^ey/);
        return { ok: true, status: 200, notModified: false, data: { total_sp: sp, unallocated_sp: 1000 } };
      },
    } as unknown as EsiClient;
    ctx = { db, esi, queue: new JobQueue(db), log: () => {}, isDev: true };
    ensureEntities(db, "character", [PILOT]);
    db.$client.prepare(`update characters set last_esi_update = unixepoch() where id = ?`).run(PILOT);
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (url.endsWith("/oauth/jwks")) return Response.json({ keys: [jwk] });
      if (url.endsWith("/v2/oauth/token")) {
        tokenForms.push(new URLSearchParams(String(init?.body)));
        if (grant === "invalid_grant")
          return Response.json(
            { error: "invalid_grant", error_description: "Invalid refresh token" },
            { status: 400 },
          );
        return Response.json({ access_token: grant.access, refresh_token: grant.refresh, expires_in: 1199 });
      }
      throw new Error(`unexpected fetch ${url}`);
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    db.$client.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const row = (sql: string) => db.$client.prepare(sql).get(PILOT) as Record<string, unknown> | undefined;
  const history = () =>
    db.$client
      .prepare(`select total_sp from character_sp_history where character_id = ? order by recorded_at`)
      .all(PILOT) as { total_sp: number }[];

  it("sso-verify links the pilot, stores the skill points and tells the waiting page", async () => {
    grant = { access: await token(), refresh: "refresh-1" };
    await ssoVerify.run({ code: "code-1", state: "s".repeat(32) }, ctx);

    expect(tokenForms[0]?.get("grant_type")).toBe("authorization_code");
    expect(tokenForms[0]?.get("code")).toBe("code-1");
    expect(kvGet<SsoVerifyResult>(db, ssoVerifyKey("s".repeat(32)))).toMatchObject({
      characterId: PILOT,
      name: "MrUnluckie Twitch",
    });
    const sso = row(`select * from character_sso where character_id = ?`);
    expect(sso?.owner_hash).toBe(OWNER);
    expect(sso?.refresh_token_enc).not.toContain("refresh-1");
    expect(decryptToken(String(sso?.refresh_token_enc), KEY)).toBe("refresh-1");
    expect(row(`select total_sp, unallocated_sp from character_skill_points where character_id = ?`)).toEqual(
      {
        total_sp: 15_000_000,
        unallocated_sp: 1000,
      },
    );
    expect(history()).toEqual([{ total_sp: 15_000_000 }]);
  });

  it("sso-verify reports a rejected code to the waiting page", async () => {
    grant = "invalid_grant";
    await ssoVerify.run({ code: "used", state: "t".repeat(32) }, ctx);
    const result = kvGet<SsoVerifyResult>(db, ssoVerifyKey("t".repeat(32)));
    expect(result && "error" in result && result.error).toMatch(/did not accept/);
    expect(row(`select 1 from character_sso where character_id = ?`)).toBeUndefined();
  });

  it("verified-skills uses the rotated refresh token and records a change", async () => {
    grant = { access: await token(), refresh: "refresh-1" };
    await ssoVerify.run({ code: "code-1", state: "s".repeat(32) }, ctx);

    // The first read an hour ago, so the next one is a row of its own.
    db.$client.prepare(`update character_sp_history set recorded_at = recorded_at - 3600`).run();
    sp = 15_500_000;
    grant = { access: await token(), refresh: "refresh-2" };
    await verifiedSkills.run({ id: PILOT }, ctx);
    expect(tokenForms[1]?.get("grant_type")).toBe("refresh_token");
    expect(tokenForms[1]?.get("refresh_token")).toBe("refresh-1");
    const enc = row(`select refresh_token_enc from character_sso where character_id = ?`)?.refresh_token_enc;
    expect(decryptToken(String(enc), KEY)).toBe("refresh-2");
    expect(history()).toEqual([{ total_sp: 15_000_000 }, { total_sp: 15_500_000 }]);

    // Unchanged skill points add no history row.
    grant = { access: await token(), refresh: "refresh-3" };
    await verifiedSkills.run({ id: PILOT }, ctx);
    expect(history()).toHaveLength(2);
  });

  it("verified-skills drops a revoked link and keeps the last value", async () => {
    grant = { access: await token(), refresh: "refresh-1" };
    await ssoVerify.run({ code: "code-1", state: "s".repeat(32) }, ctx);

    grant = "invalid_grant";
    await verifiedSkills.run({ id: PILOT }, ctx);
    const sso = row(`select refresh_token_enc, revoked_at from character_sso where character_id = ?`);
    expect(sso?.refresh_token_enc).toBeNull();
    expect(sso?.revoked_at).not.toBeNull();
    const points = row(`select total_sp, revoked_at from character_skill_points where character_id = ?`);
    expect(points?.total_sp).toBe(15_000_000);
    expect(points?.revoked_at).not.toBeNull();
  });

  it("verified-skills drops the link when the character moved to another account", async () => {
    grant = { access: await token(), refresh: "refresh-1" };
    await ssoVerify.run({ code: "code-1", state: "s".repeat(32) }, ctx);

    grant = { access: await token({ owner: "owner-hash-2" }), refresh: "refresh-2" };
    await verifiedSkills.run({ id: PILOT }, ctx);
    expect(row(`select revoked_at from character_sso where character_id = ?`)?.revoked_at).not.toBeNull();
  });
});
