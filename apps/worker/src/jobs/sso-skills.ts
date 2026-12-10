import { characterSkillPoints, characterSpHistory, characterSso, characters, kvCache } from "@evetrace/db";
import { EsiThrottledError } from "@evetrace/esi";
import { type SsoVerifyResult, ssoVerifyKey } from "@evetrace/shared";
import { and, desc, eq, isNotNull, like, lt } from "drizzle-orm";
import type { JobContext } from "../context";
import { ensureEntities } from "../lib/entities";
import { kvSet } from "../lib/kv";
import { nowSec } from "../lib/util";
import { refreshCharacter, syncCorpHistory } from "../services/characters";
import {
  decryptToken,
  encryptToken,
  exchangeCode,
  refreshTokens,
  type SsoConfig,
  SsoGrantError,
  ssoConfig,
  verifyAccessToken,
} from "../services/sso";
import { defineJob } from "./types";

/** Linked pilots whose skill points are older than this get a refresh from the daily sweep. */
const SWEEP_AGE_S = 20 * 3600;

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err)).slice(0, 300);

/** Read the pilot's skill points with a fresh access token and store them; a change adds a history row. */
async function storeSkills(ctx: JobContext, id: number, accessToken: string): Promise<number> {
  const res = await ctx.esi.characterSkills(id, accessToken);
  if (!res.ok) throw new Error(`ESI /characters/${id}/skills/ -> ${res.status} ${res.error ?? ""}`.trim());
  const totalSp = res.data.total_sp;
  const unallocatedSp = res.data.unallocated_sp ?? 0;
  const now = new Date();
  ctx.db
    .insert(characterSkillPoints)
    .values({ characterId: id, totalSp, unallocatedSp, fetchedAt: now, verifiedAt: now })
    .onConflictDoUpdate({
      target: characterSkillPoints.characterId,
      set: { totalSp, unallocatedSp, fetchedAt: now, revokedAt: null },
    })
    .run();
  const last = ctx.db
    .select({ totalSp: characterSpHistory.totalSp })
    .from(characterSpHistory)
    .where(eq(characterSpHistory.characterId, id))
    .orderBy(desc(characterSpHistory.recordedAt))
    .limit(1)
    .get();
  if (last?.totalSp !== totalSp)
    ctx.db
      .insert(characterSpHistory)
      .values({ characterId: id, recordedAt: now, totalSp })
      // Two reads in one second: the later one counts.
      .onConflictDoUpdate({
        target: [characterSpHistory.characterId, characterSpHistory.recordedAt],
        set: { totalSp },
      })
      .run();
  return totalSp;
}

function queueSkillRefresh(ctx: JobContext, id: number, priority: number, delayS = 0): void {
  ctx.queue.enqueue(
    "verified-skills",
    { id },
    {
      dedupeKey: `verified-skills:${id}`,
      priority,
      maxAttempts: 3,
      runAt: new Date((nowSec() + delayS) * 1000),
    },
  );
}

/**
 * On-demand: a pilot came back from EVE SSO ("Verify me") and waits on /verify/<state>. Trades the
 * one-time code for tokens, checks the access token, stores the encrypted refresh token and reads
 * the skill points. The outcome goes to kv_cache `sso-verify:<state>` for the waiting page. One
 * attempt only: the code works once and expires in minutes.
 */
export const ssoVerify = defineJob<{ code: string; state: string }>({
  type: "sso-verify",
  concurrency: 2,
  urgent: true,
  async run({ code, state }, ctx) {
    const done = (result: { characterId: number; name?: string } | { error: string }) =>
      kvSet(ctx.db, ssoVerifyKey(state), { at: nowSec(), ...result } satisfies SsoVerifyResult);
    const cfg = ssoConfig();
    if (!cfg) {
      done({ error: "EVE login is not set up on this server." });
      return;
    }

    let identity: Awaited<ReturnType<typeof verifyAccessToken>>;
    let accessToken: string;
    try {
      const tokens = await exchangeCode(cfg, code);
      identity = await verifyAccessToken(tokens.accessToken, cfg.clientId);
      accessToken = tokens.accessToken;
      link(ctx, cfg, identity.characterId, identity.owner, identity.scopes, tokens.refreshToken);
    } catch (err) {
      ctx.log(`[sso-verify] login failed: ${errorText(err)}`);
      done({
        error:
          err instanceof SsoGrantError
            ? "EVE Online did not accept the login (it may have taken too long). Please try again."
            : "The login could not be checked with EVE Online. Please try again.",
      });
      return;
    }

    const id = identity.characterId;
    ensureEntities(ctx.db, "character", [id]);
    const known = ctx.db
      .select({ at: characters.lastEsiUpdate })
      .from(characters)
      .where(eq(characters.id, id))
      .get();
    if (!known?.at) {
      // A pilot we never fetched: build the profile now, the page opens next.
      try {
        await refreshCharacter(ctx, id);
        await syncCorpHistory(ctx, id);
      } catch (err) {
        ctx.log(`[sso-verify] ${id}: profile fetch failed, queued: ${errorText(err)}`);
        ctx.queue.enqueue(
          "refresh-character",
          { id },
          { dedupeKey: `refresh-character:${id}`, priority: 5, maxAttempts: 3 },
        );
      }
    }
    try {
      const sp = await storeSkills(ctx, id, accessToken);
      ctx.log(`[sso-verify] ${id} linked: ${sp} SP`);
    } catch (err) {
      // The link stands; the skill points follow from the refresh job.
      ctx.log(`[sso-verify] ${id} linked, skills read failed: ${errorText(err)}`);
      queueSkillRefresh(
        ctx,
        id,
        5,
        err instanceof EsiThrottledError ? Math.ceil(err.retryAfterMs / 1000) : 30,
      );
    }
    // The pilot picked at EVE's login, which may not be the one whose page the button was on.
    done({ characterId: id, name: identity.name });
  },
});

/** Store (or replace) the link of a pilot; a new login also lifts an earlier revocation. */
function link(
  ctx: JobContext,
  cfg: SsoConfig,
  id: number,
  ownerHash: string,
  scopes: string[],
  refreshToken: string,
): void {
  const now = new Date();
  const row = {
    ownerHash,
    refreshTokenEnc: encryptToken(refreshToken, cfg.tokenKey),
    scopes: scopes.join(" "),
    refreshedAt: now,
    revokedAt: null,
    lastError: null,
  };
  ctx.db
    .insert(characterSso)
    .values({ characterId: id, linkedAt: now, ...row })
    .onConflictDoUpdate({ target: characterSso.characterId, set: { linkedAt: now, ...row } })
    .run();
}

/** The link no longer works: keep the last value, but say it is not kept current any more. */
function revoke(ctx: JobContext, id: number, reason: string): void {
  const now = new Date();
  ctx.db
    .update(characterSso)
    .set({ refreshTokenEnc: null, revokedAt: now, lastError: reason })
    .where(eq(characterSso.characterId, id))
    .run();
  ctx.db
    .update(characterSkillPoints)
    .set({ revokedAt: now })
    .where(eq(characterSkillPoints.characterId, id))
    .run();
}

/**
 * Keep a linked pilot's skill points current: a page view asks for this every few hours at most,
 * the daily sweep for every link. Uses the stored refresh token (stores the rotated one), reads the
 * skill points, and drops the link when Fenris Creations rejects the token.
 */
export const verifiedSkills = defineJob<{ id: number }>({
  type: "verified-skills",
  concurrency: 2,
  async run({ id }, ctx) {
    const cfg = ssoConfig();
    if (!cfg) return;
    const sso = ctx.db.select().from(characterSso).where(eq(characterSso.characterId, id)).get();
    if (!sso?.refreshTokenEnc) return;

    let accessToken: string;
    try {
      const tokens = await refreshTokens(cfg, decryptToken(sso.refreshTokenEnc, cfg.tokenKey));
      const identity = await verifyAccessToken(tokens.accessToken, cfg.clientId);
      if (identity.characterId !== id) throw new SsoGrantError("token belongs to another character");
      if (identity.owner !== sso.ownerHash) throw new SsoGrantError("character moved to another account");
      accessToken = tokens.accessToken;
      ctx.db
        .update(characterSso)
        .set({
          refreshTokenEnc: encryptToken(tokens.refreshToken, cfg.tokenKey),
          refreshedAt: new Date(),
          lastError: null,
        })
        .where(eq(characterSso.characterId, id))
        .run();
    } catch (err) {
      if (err instanceof SsoGrantError) {
        revoke(ctx, id, errorText(err));
        ctx.log(`[verified-skills] ${id}: link revoked (${errorText(err)})`);
        return;
      }
      ctx.db
        .update(characterSso)
        .set({ lastError: errorText(err) })
        .where(eq(characterSso.characterId, id))
        .run();
      throw err;
    }
    const sp = await storeSkills(ctx, id, accessToken);
    ctx.log(`[verified-skills] ${id}: ${sp} SP`);
  },
});

/** Daily: refresh every linked pilot not refreshed for a day, and drop old SSO login outcomes. */
export const verifiedSkillsSweep = defineJob({
  type: "verified-skills-sweep",
  concurrency: 1,
  schedule: "40 3 * * *",
  async run(_payload, ctx) {
    if (!ssoConfig()) return;
    const cutoff = new Date((nowSec() - SWEEP_AGE_S) * 1000);
    const due = ctx.db
      .select({ id: characterSso.characterId })
      .from(characterSso)
      .where(and(isNotNull(characterSso.refreshTokenEnc), lt(characterSso.refreshedAt, cutoff)))
      .all();
    for (const { id } of due) queueSkillRefresh(ctx, id, 90);
    ctx.db
      .delete(kvCache)
      .where(
        and(like(kvCache.key, "sso-verify:%"), lt(kvCache.updatedAt, new Date((nowSec() - 86400) * 1000))),
      )
      .run();
    ctx.log(`[verified-skills-sweep] ${due.length} linked pilots queued`);
  },
});
