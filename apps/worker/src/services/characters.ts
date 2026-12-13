import { deriveEndDates } from "@evetrace/analysis";
import type { EsiAffiliation, EsiCharacter } from "@evetrace/esi";
import { DOOMHEIM_CORP_ID } from "@evetrace/shared";
import type { JobContext } from "../context";
import { logChange, recordChanges } from "../lib/changes";
import { ensureEntities, markAllianceRecalc, markCorpRecalc } from "../lib/entities";
import { nowSec, toSec } from "../lib/util";

interface CharRow {
  id: number;
  name: string | null;
  corporation_id: number | null;
  alliance_id: number | null;
  faction_id: number | null;
  birthday: number | null;
  security_status: number | null;
  title: string | null;
  is_biomassed: number;
  last_employment_change: number | null;
  last_killmail_at: number | null;
  priority_tier: number;
  last_esi_update: number | null;
}

const getChar = (ctx: JobContext, id: number) =>
  ctx.db.$client.prepare(`select * from characters where id = ?`).get(id) as CharRow | undefined;

const DAY = 86_400;

/**
 * Priority tier drives how often the affiliation sweep re-checks a character:
 * 0 hot (changed corp in last 7 days), 1 active (killmail in 30d or change in 90d), 2 normal, 3 dormant/biomassed.
 */
export function tierFor(
  row: Pick<CharRow, "is_biomassed" | "last_employment_change" | "last_killmail_at">,
): number {
  if (row.is_biomassed) return 3;
  const now = nowSec();
  const change = row.last_employment_change ?? 0;
  const km = row.last_killmail_at ?? 0;
  if (now - change < 7 * DAY) return 0;
  if (now - km < 30 * DAY || now - change < 90 * DAY) return 1;
  if (now - change > 3 * 365 * DAY && now - km > 365 * DAY) return 3;
  return 2;
}

function setBiomassed(ctx: JobContext, id: number, row: CharRow | undefined) {
  if (row?.is_biomassed) return;
  // Conditional update: two jobs may have read the row before either wrote it; only the one
  // that actually flips the flag logs the change.
  const { changes } = ctx.db.$client
    .prepare(
      `update characters set is_biomassed = 1, biomassed_at = ?, corporation_id = ?, alliance_id = null,
         faction_id = null, priority_tier = 3, history_stale = 1 where id = ? and is_biomassed = 0`,
    )
    .run(nowSec(), DOOMHEIM_CORP_ID, id);
  if (changes === 0) return;
  // Only a character seen alive (in a corp other than Doomheim) was biomassed now. A freshly
  // discovered id that is already in Doomheim was deleted at some unknown time before: marked, not
  // reported, or the biomass list fills with long-gone characters nobody saw leave.
  const seenAlive = row?.corporation_id != null && row.corporation_id !== DOOMHEIM_CORP_ID;
  if (row?.name && seenAlive)
    logChange(ctx.db, "character", id, "biomassed", row.corporation_id, DOOMHEIM_CORP_ID);
  markCorpRecalc(ctx.db, row?.corporation_id);
  markAllianceRecalc(ctx.db, row?.alliance_id);
}

/**
 * Port of classes/characters.js#parse (GET /characters/{id}): name, birthday, sec status, ...
 * Corp/alliance stay owned by the affiliation sweep, except on the very first fill.
 */
export async function refreshCharacter(ctx: JobContext, id: number): Promise<void> {
  ensureEntities(ctx.db, "character", [id]);
  const before = getChar(ctx, id);
  let res = await ctx.esi.character(id);
  // A 304 means "as you have it", which is only true when the details were stored. An ETag kept
  // without its data would otherwise leave the character empty for good: ask once more without it.
  if (!res.ok && res.notModified && before?.birthday == null) res = await ctx.esi.character(id, false);
  const t = nowSec();

  if (!res.ok) {
    if (res.notModified) {
      ctx.db.$client.prepare(`update characters set last_esi_update = ? where id = ?`).run(t, id);
      return;
    }
    if (res.status === 404) {
      // Deleted character: keep a placeholder name like the old site did.
      ctx.db.$client
        .prepare(`update characters set name = coalesce(name, ?), last_esi_update = ? where id = ?`)
        .run(`Character ${id}`, t, id);
      setBiomassed(ctx, id, before);
      return;
    }
    throw new Error(`ESI character ${id}: ${res.status} ${res.error ?? ""}`);
  }
  storeCharacter(ctx, id, res.data, before);
}

/**
 * Write one GET /characters/{id} answer. Whoever fetched it stores it: the ESI client keeps the
 * ETag of every answer, so dropping the data would make the next fetch a 304 for nothing stored.
 * The character row must exist (ensureEntities).
 */
export function storeCharacter(
  ctx: JobContext,
  id: number,
  c: EsiCharacter,
  before: CharRow | undefined = getChar(ctx, id),
): void {
  const t = nowSec();
  // First ESI fetch: the name may already be known from /universe/names, but nothing "changed".
  const initial = !before?.last_esi_update || before.birthday == null;
  const sec = c.security_status === undefined ? null : Math.round(c.security_status * 1000) / 1000;
  recordChanges(
    ctx.db,
    "character",
    id,
    { name: before?.name, title: before?.title },
    { name: c.name, title: c.title ?? null },
    initial,
  );

  ctx.db.$client
    .prepare(
      `update characters set name = ?, birthday = ?, gender = ?, race_id = ?, bloodline_id = ?,
         security_status = ?, title = ?, last_esi_update = ?,
         corporation_id = coalesce(corporation_id, ?), alliance_id = case when corporation_id is null then ? else alliance_id end,
         faction_id = case when corporation_id is null then ? else faction_id end
       where id = ?`,
    )
    .run(
      c.name,
      toSec(c.birthday),
      c.gender,
      c.race_id,
      c.bloodline_id,
      sec,
      c.title ?? null,
      t,
      c.corporation_id,
      c.alliance_id ?? null,
      c.faction_id ?? null,
      id,
    );

  // Sec status history: write a snapshot when the value moved (or on first fill).
  if (
    sec !== null &&
    (before?.security_status === null ||
      before?.security_status === undefined ||
      Math.abs(before.security_status - sec) >= 0.01)
  ) {
    ctx.db.$client
      .prepare(
        `insert into sec_status_snapshots (character_id, recorded_at, value) values (?, ?, ?) on conflict do nothing`,
      )
      .run(id, t, sec);
  }

  ensureEntities(ctx.db, "corporation", [c.corporation_id]);
  ensureEntities(ctx.db, "alliance", [c.alliance_id]);
  if (c.corporation_id === DOOMHEIM_CORP_ID) setBiomassed(ctx, id, getChar(ctx, id));
}

/**
 * Port of classes/characters.js#parse_corps: mirror ESI corporationhistory, derive end dates
 * (lead() by record_id; Doomheim closes the open stint) and fix lastEmploymentChange
 * (the old code wrote "now" instead of the real start date).
 */
export async function syncCorpHistory(ctx: JobContext, id: number): Promise<void> {
  const res = await ctx.esi.characterCorpHistory(id);
  if (!res.ok) {
    if (res.notModified || res.status === 404) {
      ctx.db.$client.prepare(`update characters set history_stale = 0 where id = ?`).run(id);
      return;
    }
    throw new Error(`ESI corp history ${id}: ${res.status} ${res.error ?? ""}`);
  }

  const char = getChar(ctx, id);
  const stints = deriveEndDates(
    res.data.map((h) => ({
      recordId: h.record_id,
      corporationId: h.corporation_id,
      startDate: new Date(h.start_date),
    })),
    char?.corporation_id,
  );
  const deleted = new Set(res.data.filter((h) => h.is_deleted).map((h) => h.record_id));
  ensureEntities(
    ctx.db,
    "corporation",
    stints.map((s) => s.corporationId),
  );

  const upsert = ctx.db.$client.prepare(
    `insert into char_corp_history (record_id, character_id, corporation_id, start_date, end_date, is_deleted)
     values (?, ?, ?, ?, ?, ?)
     on conflict(record_id) do update set corporation_id = excluded.corporation_id, start_date = excluded.start_date,
       end_date = excluded.end_date, is_deleted = excluded.is_deleted`,
  );
  const latest = stints.at(-1);
  ctx.db.$client.transaction(() => {
    for (const s of stints) {
      upsert.run(
        s.recordId,
        id,
        s.corporationId,
        toSec(s.startDate),
        s.endDate ? toSec(s.endDate) : null,
        deleted.has(s.recordId) ? 1 : 0,
      );
    }
    ctx.db.$client
      .prepare(`update characters set history_stale = 0, last_employment_change = ? where id = ?`)
      .run(latest ? toSec(latest.startDate) : null, id);
    const fresh = getChar(ctx, id);
    if (fresh)
      ctx.db.$client.prepare(`update characters set priority_tier = ? where id = ?`).run(tierFor(fresh), id);
  })();
  // Joins changed → corp activity/member stats need a recalculation.
  if (latest) markCorpRecalc(ctx.db, latest.corporationId);
}

/**
 * Port of update_characters_by_affiliation_5yr.js: detect corp/alliance/faction moves.
 * Moves mark history stale, log an entity change, flag both corps/alliances for recalc
 * and promote the character to the hot tier.
 */
export function applyAffiliations(
  ctx: JobContext,
  rows: EsiAffiliation[],
): { moved: number; biomassed: number } {
  const t = nowSec();
  let moved = 0;
  let biomassed = 0;
  const update = ctx.db.$client.prepare(
    `update characters set corporation_id = ?, alliance_id = ?, faction_id = ?, history_stale = 1,
       priority_tier = 0, last_employment_change = ? where id = ?`,
  );
  const checked = ctx.db.$client.prepare(`update characters set last_affiliation_check = ? where id = ?`);
  const latestHistory = ctx.db.$client.prepare(
    `select corporation_id from char_corp_history where character_id = ? order by record_id desc limit 1`,
  );
  const staleHistory = ctx.db.$client.prepare(`update characters set history_stale = 1 where id = ?`);

  ensureEntities(
    ctx.db,
    "corporation",
    rows.map((r) => r.corporation_id),
  );
  ensureEntities(
    ctx.db,
    "alliance",
    rows.map((r) => r.alliance_id),
  );

  ctx.db.$client.transaction(() => {
    for (const a of rows) {
      const prev = getChar(ctx, a.character_id);
      if (!prev) continue;
      const alliance = a.alliance_id ?? null;
      const faction = a.faction_id ?? null;
      const firstCheck = prev.corporation_id === null;

      if (a.corporation_id === DOOMHEIM_CORP_ID) {
        if (!prev.is_biomassed) {
          setBiomassed(ctx, a.character_id, prev);
          biomassed++;
        }
      } else if (
        prev.corporation_id !== a.corporation_id ||
        prev.alliance_id !== alliance ||
        prev.faction_id !== faction
      ) {
        update.run(
          a.corporation_id,
          alliance,
          faction,
          firstCheck ? prev.last_employment_change : t,
          a.character_id,
        );
        if (!firstCheck) {
          moved++;
          if (prev.corporation_id !== a.corporation_id)
            logChange(
              ctx.db,
              "character",
              a.character_id,
              "corporation",
              prev.corporation_id,
              a.corporation_id,
            );
          if (prev.alliance_id !== alliance)
            logChange(ctx.db, "character", a.character_id, "alliance", prev.alliance_id, alliance);
          if (prev.faction_id !== faction)
            logChange(ctx.db, "character", a.character_id, "faction", prev.faction_id, faction);
        }
        markCorpRecalc(ctx.db, prev.corporation_id, a.corporation_id);
        markAllianceRecalc(ctx.db, prev.alliance_id, alliance);
      } else {
        // Self-heal: the newest history row must match the current corp.
        const last = latestHistory.get(a.character_id) as { corporation_id: number } | undefined;
        if (last && last.corporation_id !== a.corporation_id) staleHistory.run(a.character_id);
      }
      checked.run(t, a.character_id);
    }
  })();
  return { moved, biomassed };
}

/**
 * Bulk name resolution via POST /universe/names (1000 ids/call). ESI rejects the whole batch
 * with 404 if one id is invalid, so split and retry (fixes the broken retry of update_names.js).
 */
export async function resolveNames(ctx: JobContext, ids: number[], depth = 0): Promise<number> {
  if (ids.length === 0) return 0;
  const res = await ctx.esi.names(ids);
  if (!res.ok) {
    if (res.status === 404 && ids.length > 1 && depth < 12) {
      const mid = Math.ceil(ids.length / 2);
      return (
        (await resolveNames(ctx, ids.slice(0, mid), depth + 1)) +
        (await resolveNames(ctx, ids.slice(mid), depth + 1))
      );
    }
    if (res.status === 404 && ids.length === 1) {
      // A single unresolvable id: mark it so it isn't retried forever.
      ctx.db.$client
        .prepare(`update characters set name = ?, last_esi_update = ? where id = ? and name is null`)
        .run(`Character ${ids[0]}`, nowSec(), ids[0]);
      return 0;
    }
    throw new Error(`ESI names: ${res.status} ${res.error ?? ""}`);
  }
  const stmts = {
    character: ctx.db.$client.prepare(
      `update characters set name = ? where id = ? and (name is null or name != ?)`,
    ),
    corporation: ctx.db.$client.prepare(
      `update corporations set name = ? where id = ? and (name is null or name != ?)`,
    ),
    alliance: ctx.db.$client.prepare(
      `update alliances set name = ? where id = ? and (name is null or name != ?)`,
    ),
  } as const;
  let n = 0;
  ctx.db.$client.transaction(() => {
    for (const r of res.data) {
      const stmt = stmts[r.category as keyof typeof stmts];
      if (stmt) n += stmt.run(r.name, r.id, r.name).changes;
    }
  })();
  return n;
}
