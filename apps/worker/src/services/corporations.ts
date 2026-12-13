import { deriveEndDates } from "@evetrace/analysis";
import { isNpcCorp, NPC_CORP_MAX_ID } from "@evetrace/shared";
import type { JobContext } from "../context";
import { recordChanges } from "../lib/changes";
import { ensureEntities, markAllianceRecalc } from "../lib/entities";
import { nowSec, toSec } from "../lib/util";

interface CorpRow {
  id: number;
  last_esi_update: number | null;
  name: string | null;
  ticker: string | null;
  alliance_id: number | null;
  faction_id: number | null;
  ceo_id: number | null;
  tax_rate: number | null;
  war_eligible: number | null;
  url: string | null;
  description: string | null;
  home_station_id: number | null;
}

/**
 * Port of update_corporations.js. Fixes the old `body.memberCount` bug (ESI sends member_count),
 * logs name/ticker/CEO/alliance/tax/... changes and syncs the alliance history.
 */
export async function refreshCorporation(ctx: JobContext, id: number): Promise<void> {
  ensureEntities(ctx.db, "corporation", [id]);
  const before = ctx.db.$client.prepare(`select * from corporations where id = ?`).get(id) as
    | CorpRow
    | undefined;
  let res = await ctx.esi.corporation(id);
  // A 304 for a corp with nothing stored (an ETag kept without its data) would leave it empty.
  if (!res.ok && res.notModified && before?.ticker == null) res = await ctx.esi.corporation(id, false);
  const t = nowSec();

  if (!res.ok) {
    if (res.notModified || res.status === 404) {
      ctx.db.$client.prepare(`update corporations set last_esi_update = ? where id = ?`).run(t, id);
      if (res.notModified) await syncAllianceHistory(ctx, id);
      return;
    }
    throw new Error(`ESI corporation ${id}: ${res.status} ${res.error ?? ""}`);
  }

  const c = res.data;
  const after = {
    name: c.name,
    ticker: c.ticker,
    alliance_id: c.alliance_id ?? null,
    faction_id: c.faction_id ?? null,
    ceo_id: c.ceo_id,
    tax_rate: Math.round(c.tax_rate * 10000) / 10000,
    war_eligible: c.war_eligible ?? null,
    url: c.url ?? null,
    description: c.description ?? null,
    home_station_id: c.home_station_id ?? null,
  };
  const changed = recordChanges(
    ctx.db,
    "corporation",
    id,
    before
      ? { ...before, war_eligible: before.war_eligible === null ? null : Boolean(before.war_eligible) }
      : {},
    after,
    !before?.last_esi_update,
  );

  // Closed corps keep existing in ESI with 0 members (CEO = Doomheim/EVE System).
  const closed = c.member_count === 0 && !isNpcCorp(id);
  ctx.db.$client
    .prepare(
      `update corporations set name = ?, ticker = ?, alliance_id = ?, faction_id = ?, ceo_id = ?, creator_id = ?,
         date_founded = ?, home_station_id = ?, tax_rate = ?, war_eligible = ?, url = ?, description = ?,
         member_count_esi = ?, is_npc = ?, is_closed = ?, last_esi_update = ?,
         needs_recalc = case when ? then 1 else needs_recalc end
       where id = ?`,
    )
    .run(
      after.name,
      after.ticker,
      after.alliance_id,
      after.faction_id,
      after.ceo_id,
      c.creator_id,
      c.date_founded ? toSec(c.date_founded) : null,
      after.home_station_id,
      after.tax_rate,
      after.war_eligible === null ? null : after.war_eligible ? 1 : 0,
      after.url,
      after.description,
      c.member_count,
      id <= NPC_CORP_MAX_ID ? 1 : 0,
      closed ? 1 : 0,
      t,
      changed.length > 0 ? 1 : 0,
      id,
    );

  if (changed.includes("alliance_id")) markAllianceRecalc(ctx.db, before?.alliance_id, after.alliance_id);
  ensureEntities(ctx.db, "alliance", [c.alliance_id]);
  ensureEntities(ctx.db, "character", [c.ceo_id, c.creator_id]);
  await syncAllianceHistory(ctx, id);
}

/** Port of syncAllianceHistory: mirror ESI alliancehistory; end_date via lead() by (start_date, record_id). */
export async function syncAllianceHistory(ctx: JobContext, id: number): Promise<void> {
  if (isNpcCorp(id)) return;
  const res = await ctx.esi.corporationAllianceHistory(id);
  if (!res.ok) {
    if (res.notModified || res.status === 404) return;
    throw new Error(`ESI alliance history ${id}: ${res.status} ${res.error ?? ""}`);
  }
  // ESI ids are monotonic per corp but the old code ordered by start_date first – keep that.
  const ordered = [...res.data].sort(
    (a, b) => toSec(a.start_date) - toSec(b.start_date) || a.record_id - b.record_id,
  );
  const withEnd = deriveEndDates(
    ordered.map((h, i) => ({
      recordId: i,
      corporationId: h.alliance_id ?? 0,
      startDate: new Date(h.start_date),
    })),
  );
  ensureEntities(
    ctx.db,
    "alliance",
    ordered.map((h) => h.alliance_id),
  );
  const upsert = ctx.db.$client.prepare(
    `insert into corp_alliance_history (corporation_id, record_id, alliance_id, start_date, end_date, is_deleted)
     values (?, ?, ?, ?, ?, ?)
     on conflict(corporation_id, record_id) do update set alliance_id = excluded.alliance_id,
       start_date = excluded.start_date, end_date = excluded.end_date, is_deleted = excluded.is_deleted`,
  );
  ctx.db.$client.transaction(() => {
    ordered.forEach((h, i) => {
      const end = withEnd[i]?.endDate;
      upsert.run(
        id,
        h.record_id,
        h.alliance_id ?? null,
        toSec(h.start_date),
        end ? toSec(end) : null,
        h.is_deleted ? 1 : 0,
      );
    });
  })();
}

/**
 * Port of recalculate_corporations.js: tracked members, average sec status and the 0-9
 * activity level floor(ln(joins in the last 90 days)).
 */
export function recalcCorporations(ctx: JobContext, limit = 500): number {
  const c = ctx.db.$client;
  const rows = c
    .prepare(`select id, alliance_id, is_npc from corporations where needs_recalc = 1 limit ?`)
    .all(limit) as {
    id: number;
    alliance_id: number | null;
    is_npc: number;
  }[];
  const members = c.prepare(
    `select count(*) n, avg(security_status) sec from characters where corporation_id = ? and is_biomassed = 0`,
  );
  const joins = c.prepare(
    `select count(*) n from char_corp_history where corporation_id = ? and start_date >= ?`,
  );
  const update = c.prepare(
    `update corporations set member_count_tracked = ?, avg_sec_status = ?, activity = ?, needs_recalc = 0 where id = ?`,
  );
  const since = nowSec() - 90 * 86_400;
  c.transaction(() => {
    for (const r of rows) {
      if (r.is_npc) {
        update.run(0, null, 9, r.id); // NPC corps hold millions of characters; skip the count like the old site.
        continue;
      }
      const m = members.get(r.id) as { n: number; sec: number | null };
      const j = (joins.get(r.id, since) as { n: number }).n;
      const activity = j > 0 ? Math.max(0, Math.min(9, Math.floor(Math.log(j)))) : 0;
      update.run(m.n, m.sec === null ? null : Math.round(m.sec * 100) / 100, activity, r.id);
      markAllianceRecalc(ctx.db, r.alliance_id);
    }
  })();
  return rows.length;
}
