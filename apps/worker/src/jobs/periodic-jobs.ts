import { computePool } from "../compute/pool";
import { ensureEntities } from "../lib/entities";
import { esiReady } from "../lib/gate";
import { kvGet, kvSet } from "../lib/kv";
import { utcDay } from "../lib/util";
import { storeCharacter } from "../services/characters";
import { defineJob } from "./types";

/**
 * Replaces cron/daily.js (mc_2..mc_7 rotation): write today's member count for every corp and
 * alliance into member_snapshots and derive 7/30-day deltas from it.
 */
export const snapshotDaily = defineJob({
  type: "snapshot-daily",
  concurrency: 1,
  schedule: "5 0 * * *",
  leaseSeconds: 1800,
  async run(_p, { db, log }) {
    const c = db.$client;
    const day = utcDay();
    const ago = (n: number) => utcDay(new Date(Date.now() - n * 86_400_000));
    c.transaction(() => {
      c.prepare(
        `insert into member_snapshots (entity_type, entity_id, day, member_count, corp_count)
         select 'corporation', id, ?, coalesce(member_count_esi, member_count_tracked), null from corporations
         where name is not null and is_npc = 0
         on conflict do update set member_count = excluded.member_count`,
      ).run(day);
      c.prepare(
        `insert into member_snapshots (entity_type, entity_id, day, member_count, corp_count)
         select 'alliance', id, ?, member_count, corp_count from alliances where name is not null
         on conflict do update set member_count = excluded.member_count, corp_count = excluded.corp_count`,
      ).run(day);
      for (const [table, kind] of [
        ["corporations", "corporation"],
        ["alliances", "alliance"],
      ] as const) {
        const current =
          table === "corporations" ? "coalesce(member_count_esi, member_count_tracked)" : "member_count";
        for (const [col, days] of [
          ["delta_7d", 7],
          ["delta_30d", 30],
        ] as const) {
          c.prepare(
            `update ${table} set ${col} = ${current} - coalesce((select member_count from member_snapshots s
               where s.entity_type = ? and s.entity_id = ${table}.id and s.day >= ? order by s.day limit 1), ${current})`,
          ).run(kind, ago(days));
        }
      }
    })();
    log(`[snapshot-daily] snapshots written for ${day}`);
  },
});

type Q = [key: string, sql: string];

const members = "coalesce(member_count_esi, member_count_tracked)";
const corpCols = `id, name, ticker, ${members} members, delta_7d delta, avg_sec_status sec`;
const alliCols =
  "id, name, ticker, member_count members, corp_count corps, delta_7d delta, avg_sec_status sec";
const player = "is_npc = 0 and is_closed = 0 and name is not null";

/** Port of cron/home.js: same lists and formulas (pirate/carebear = avg_sec * ln(members)). */
function toplistQueries(): Q[] {
  const q: Q[] = [
    [
      "alli:biggest",
      `select ${alliCols} from alliances where is_closed = 0 order by member_count desc limit 10`,
    ],
    [
      "alli:growing",
      `select ${alliCols} from alliances where is_closed = 0 and delta_7d > 0 order by delta_7d desc limit 10`,
    ],
    [
      "alli:shrinking",
      `select ${alliCols} from alliances where is_closed = 0 and delta_7d < 0 order by delta_7d limit 10`,
    ],
    ["alli:most_corps", `select ${alliCols} from alliances order by corp_count desc limit 10`],
    [
      "alli:pirate",
      `select ${alliCols} from alliances where member_count > 0 and avg_sec_status is not null order by avg_sec_status * ln(member_count) limit 10`,
    ],
    [
      "alli:carebear",
      `select ${alliCols} from alliances where member_count > 0 and avg_sec_status is not null order by avg_sec_status * ln(member_count) desc limit 10`,
    ],
    [
      "alli:dead",
      `select ${alliCols} from alliances where name is not null and (member_count = 0 or corp_count = 0) order by delta_7d limit 10`,
    ],
    [
      "alli:newest",
      `select ${alliCols} from alliances where corp_count > 0 order by date_founded desc nulls last limit 10`,
    ],
  ];
  for (const [suffix, where] of [
    ["independent", "alliance_id is null"],
    ["allied", "alliance_id is not null"],
  ] as const) {
    const base = `from corporations where ${player} and ${where}`;
    q.push(
      [
        `corp:${suffix}:biggest`,
        `select ${corpCols} ${base} and activity > 0 order by ${members} desc limit 10`,
      ],
      [
        `corp:${suffix}:growing`,
        `select ${corpCols} ${base} and delta_7d > 0 order by delta_7d desc limit 10`,
      ],
      [`corp:${suffix}:shrinking`, `select ${corpCols} ${base} and delta_7d < 0 order by delta_7d limit 10`],
      [
        `corp:${suffix}:active`,
        `select ${corpCols} ${base} and ${members} > 25 and activity > 0 order by ln(${members}) * ln(activity + 1) desc, delta_7d desc limit 10`,
      ],
      [
        `corp:${suffix}:pirate`,
        `select ${corpCols} ${base} and ${members} > 0 and avg_sec_status is not null and activity > 0 order by avg_sec_status * ln(${members}) limit 10`,
      ],
      [
        `corp:${suffix}:carebear`,
        `select ${corpCols} ${base} and ${members} > 0 and avg_sec_status is not null and activity > 0 order by avg_sec_status * ln(${members}) desc limit 10`,
      ],
      [
        `corp:${suffix}:newest_recruiting`,
        `select ${corpCols} ${base} and ${members} > 25 and delta_7d > 5 order by date_founded desc nulls last limit 10`,
      ],
    );
  }
  return q;
}

/** Replaces cron/home.js – results go to kv_cache instead of Redis. */
export const buildToplists = defineJob({
  type: "build-toplists",
  concurrency: 1,
  schedule: "10 */2 * * *",
  async run(_p, { db, log }) {
    const lists: Record<string, unknown[]> = {};
    // ~4 s of reads in all: on a compute thread, list by list, so the worker's loop is not held up.
    const pool = computePool(db);
    for (const [key, sql] of toplistQueries()) {
      try {
        lists[key] = await pool.all(sql);
      } catch (e) {
        log(`[build-toplists] ${key} failed: ${e instanceof Error ? e.message : e}`);
      }
    }
    kvSet(db, "toplists", { generatedAt: new Date().toISOString(), lists });
    log(`[build-toplists] ${Object.keys(lists).length} lists`);
  },
});

/** Port of cron/stats.js, plus killmail/history coverage numbers. */
export const buildStats = defineJob({
  type: "build-stats",
  concurrency: 1,
  schedule: "20 */4 * * *",
  async run(_p, { db, log }) {
    // Full counts over the biggest tables take ~25 s together: on a compute thread, one by one, so
    // the worker's loop keeps claiming jobs meanwhile.
    const pool = computePool(db);
    const one = async <T>(sql: string) => (await pool.all<T>(sql))[0] as T;
    const n = async (sql: string) => (await one<{ n: number }>(`select (${sql}) n`)).n ?? 0;
    const stats = {
      generatedAt: new Date().toISOString(),
      characters: await n("select count(*) from characters"),
      charactersNamed: await n("select count(*) from characters where name is not null"),
      charactersBiomassed: await n("select count(*) from characters where is_biomassed = 1"),
      charactersInAlliances: await n("select count(*) from characters where alliance_id is not null"),
      charactersInFactionWarfare: await n("select count(*) from characters where faction_id is not null"),
      historyPending: await n("select count(*) from characters where history_stale = 1"),
      corporations: await n("select count(*) from corporations"),
      playerCorporations: await n("select count(*) from corporations where is_npc = 0"),
      npcCorporations: await n("select count(*) from corporations where is_npc = 1"),
      closedCorporations: await n("select count(*) from corporations where is_closed = 1"),
      alliedCorporations: await n(
        "select count(*) from corporations where is_npc = 0 and alliance_id is not null",
      ),
      activeCorporations: await n("select count(*) from corporations where is_npc = 0 and activity > 0"),
      alliances: await n("select count(*) from alliances"),
      populatedAlliances: await n("select count(*) from alliances where corp_count > 0"),
      killmails: await n("select count(*) from killmails"),
      killmailParticipants: await n("select count(*) from killmail_participants"),
      historyRows: await n("select count(*) from char_corp_history"),
      changesLast24h: await n(`select count(*) from entity_changes where detected_at > unixepoch() - 86400`),
      avgPlayerCorpMembers: (
        await one<{ v: number | null }>(
          `select avg(coalesce(member_count_esi, member_count_tracked)) v from corporations where is_npc = 0 and is_closed = 0`,
        )
      ).v,
      largestCorporation: await one(
        `select id, name, ${members} members from corporations where is_npc = 0 order by ${members} desc limit 1`,
      ),
      largestAlliance: await one(
        `select id, name, member_count members from alliances order by member_count desc limit 1`,
      ),
    };
    kvSet(db, "stats:summary", stats);
    log(`[build-stats] chars=${stats.characters} corps=${stats.corporations} kms=${stats.killmails}`);
  },
});

/**
 * Port of populate_newbies.js: probe for newly created characters above the highest known id.
 * Production only (the old site disabled it in dev too).
 */
export const discoverNewCharacters = defineJob({
  type: "discover-new-characters",
  concurrency: 1,
  schedule: "*/15 * * * * *",
  productionOnly: true,
  async run(_p, ctx) {
    if (!esiReady(ctx)) return;
    const state = kvGet<{ maxId: number }>(ctx.db, "discover:max-char-id");
    const maxId =
      state?.maxId ??
      (
        ctx.db.$client
          .prepare(`select max(id) m from characters where id > 2112000000 and id < 2200000000`)
          .get() as { m: number | null }
      ).m;
    if (!maxId) return;
    const next = maxId + Math.floor(Math.random() * 100) + 1;
    const res = await ctx.esi.character(next);
    if (!res.ok) return;
    const range = Array.from({ length: next - maxId }, (_, i) => maxId + 1 + i);
    const created = ensureEntities(ctx.db, "character", range);
    // The probe already holds the details of the newest character: keep them (one call fewer),
    // and the ETag the client stored with them then matches what is in the row.
    storeCharacter(ctx, next, res.data);
    kvSet(ctx.db, "discover:max-char-id", { maxId: next });
    ctx.log(`[discover-new-characters] +${created.length}, max id now ${next}`);
  },
});
