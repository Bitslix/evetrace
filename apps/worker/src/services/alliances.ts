import type { JobContext } from "../context";
import { recordChanges } from "../lib/changes";
import { ensureEntities, markCorpRecalc } from "../lib/entities";
import { nowSec, toSec } from "../lib/util";

interface AllianceRow {
  id: number;
  last_esi_update: number | null;
  name: string | null;
  ticker: string | null;
  executor_corp_id: number | null;
  faction_id: number | null;
}

/**
 * Port of update_alliances.js: alliance details + member corporation list.
 * Corps that left get alliance_id cleared; characters of affected corps get their
 * affiliation check reset so the sweep picks them up immediately.
 */
export async function refreshAlliance(ctx: JobContext, id: number): Promise<void> {
  ensureEntities(ctx.db, "alliance", [id]);
  const c = ctx.db.$client;
  const before = c.prepare(`select * from alliances where id = ?`).get(id) as AllianceRow | undefined;
  const t = nowSec();
  let res = await ctx.esi.alliance(id);
  // A 304 for an alliance with nothing stored (an ETag kept without its data) would leave it empty.
  if (!res.ok && res.notModified && before?.ticker == null) res = await ctx.esi.alliance(id, false);

  if (res.ok) {
    const a = res.data;
    const after = {
      name: a.name,
      ticker: a.ticker,
      executor_corp_id: a.executor_corporation_id ?? null,
      faction_id: a.faction_id ?? null,
    };
    recordChanges(ctx.db, "alliance", id, { ...before }, after, !before?.last_esi_update);
    c.prepare(
      `update alliances set name = ?, ticker = ?, executor_corp_id = ?, faction_id = ?, creator_id = ?,
         creator_corp_id = ?, date_founded = ?, last_esi_update = ? where id = ?`,
    ).run(
      after.name,
      after.ticker,
      after.executor_corp_id,
      after.faction_id,
      a.creator_id,
      a.creator_corporation_id,
      toSec(a.date_founded),
      t,
      id,
    );
    ensureEntities(ctx.db, "corporation", [a.executor_corporation_id, a.creator_corporation_id]);
    ensureEntities(ctx.db, "character", [a.creator_id]);
  } else if (res.notModified || res.status === 404) {
    c.prepare(`update alliances set last_esi_update = ? where id = ?`).run(t, id);
  } else {
    throw new Error(`ESI alliance ${id}: ${res.status} ${res.error ?? ""}`);
  }

  const corps = await ctx.esi.allianceCorporations(id);
  if (!corps.ok) {
    if (corps.notModified || corps.status === 404) return;
    throw new Error(`ESI alliance corps ${id}: ${corps.status} ${corps.error ?? ""}`);
  }
  const members = corps.data;
  ensureEntities(ctx.db, "corporation", members);
  const placeholders = members.map(() => "?").join(",") || "null";
  c.transaction(() => {
    const leaving = c
      .prepare(`select id from corporations where alliance_id = ? and id not in (${placeholders})`)
      .all(id, ...members) as { id: number }[];
    const joining = c
      .prepare(
        `select id from corporations where id in (${placeholders}) and (alliance_id is null or alliance_id != ?)`,
      )
      .all(...members, id) as { id: number }[];
    c.prepare(
      `update corporations set alliance_id = null where alliance_id = ? and id not in (${placeholders})`,
    ).run(id, ...members);
    if (members.length) {
      c.prepare(`update corporations set alliance_id = ? where id in (${placeholders})`).run(id, ...members);
    }
    const touched = [...leaving, ...joining].map((r) => r.id);
    markCorpRecalc(ctx.db, ...touched);
    if (touched.length) {
      c.prepare(
        `update characters set last_affiliation_check = null where corporation_id in (${touched.map(() => "?").join(",")})`,
      ).run(...touched);
    }
    c.prepare(`update alliances set is_closed = ?, needs_recalc = 1 where id = ?`).run(
      members.length === 0 ? 1 : 0,
      id,
    );
  })();
}

/**
 * Port of recalculate_alliances.js. Member count is the sum of the member corps' ESI member counts
 * (authoritative), sec status is averaged over tracked characters.
 */
export function recalcAlliances(ctx: JobContext, limit = 500): number {
  const c = ctx.db.$client;
  const rows = c.prepare(`select id from alliances where needs_recalc = 1 limit ?`).all(limit) as {
    id: number;
  }[];
  const corpStats = c.prepare(
    `select count(*) corps, coalesce(sum(coalesce(member_count_esi, member_count_tracked)), 0) members
     from corporations where alliance_id = ?`,
  );
  const sec = c.prepare(
    `select avg(security_status) sec from characters where alliance_id = ? and is_biomassed = 0`,
  );
  const update = c.prepare(
    `update alliances set corp_count = ?, member_count = ?, avg_sec_status = ?, needs_recalc = 0 where id = ?`,
  );
  c.transaction(() => {
    for (const r of rows) {
      const s = corpStats.get(r.id) as { corps: number; members: number };
      const a = sec.get(r.id) as { sec: number | null };
      update.run(s.corps, s.members, a.sec === null ? null : Math.round(a.sec * 100) / 100, r.id);
    }
  })();
  return rows.length;
}
