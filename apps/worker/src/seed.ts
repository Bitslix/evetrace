import type { JobContext } from "./context";
import { chunk, pEach } from "./lib/util";
import { recalcAlliances, refreshAlliance } from "./services/alliances";
import { applyAffiliations, refreshCharacter, resolveNames, syncCorpHistory } from "./services/characters";
import { recalcCorporations, refreshCorporation } from "./services/corporations";
import { pullKillmails } from "./services/zkill-backfill";

export interface SeedOptions {
  corp?: number;
  alliance?: number;
  character?: number;
  /** 1 = entity + members, 2 = also every corp found in the members' histories. */
  depth: number;
  /** zKillboard pages of killmails to pull (used to discover members). */
  pages: number;
  /** Cap on member characters refreshed in depth. */
  maxMembers: number;
}

/**
 * Dev seed: crawl one corp / alliance / character completely so the local SQLite has
 * realistic, connected data without running the full-universe crawl.
 * ESI has no public member lists, so members are discovered from the entity's killmails.
 */
export async function seed(ctx: JobContext, o: SeedOptions): Promise<void> {
  const { log } = ctx;
  const memberIds = new Set<number>();

  if (o.character) {
    log(`[seed] character ${o.character}`);
    memberIds.add(o.character);
    await pullKillmails(ctx, "characterID", o.character, o.pages);
  }

  if (o.alliance) {
    log(`[seed] alliance ${o.alliance}`);
    await refreshAlliance(ctx, o.alliance);
    const corps = ctx.db.$client
      .prepare(`select id from corporations where alliance_id = ?`)
      .all(o.alliance) as {
      id: number;
    }[];
    log(`[seed] ${corps.length} member corporations`);
    await pEach(
      corps,
      6,
      (c) => refreshCorporation(ctx, c.id),
      (c, e) => log(`[seed] corp ${c.id}: ${e}`),
    );
    await pullKillmails(ctx, "allianceID", o.alliance, o.pages);
    for (const id of participants(ctx, "alliance_id", o.alliance)) memberIds.add(id);
  }

  if (o.corp) {
    log(`[seed] corporation ${o.corp}`);
    await refreshCorporation(ctx, o.corp);
    await pullKillmails(ctx, "corporationID", o.corp, o.pages);
    for (const id of participants(ctx, "corporation_id", o.corp)) memberIds.add(id);
  }

  const members = [...memberIds].slice(0, o.maxMembers);
  log(`[seed] ${members.length} member characters → affiliation, details, history`);
  for (const batch of chunk(members, 1000)) {
    const res = await ctx.esi.affiliation(batch);
    if (res.ok) applyAffiliations(ctx, res.data);
  }
  let failed = 0;
  await pEach(
    members,
    12,
    async (id) => {
      await refreshCharacter(ctx, id);
      await syncCorpHistory(ctx, id);
    },
    () => failed++,
  );
  if (failed) log(`[seed] ${failed} characters failed`);

  if (o.depth >= 2 && members.length) {
    const corps = ctx.db.$client
      .prepare(
        `select distinct corporation_id id from char_corp_history
         where character_id in (${members.map(() => "?").join(",")})`,
      )
      .all(...members) as { id: number }[];
    log(`[seed] depth 2: ${corps.length} corporations from member histories`);
    await pEach(
      corps,
      8,
      (c) => refreshCorporation(ctx, c.id),
      () => {},
    );
  }

  // Names for everything discovered along the way (killmail participants, histories, CEOs).
  const unnamed = (
    ctx.db.$client
      .prepare(
        `select id from characters where name is null union all select id from corporations where name is null
         union all select id from alliances where name is null limit 20000`,
      )
      .all() as { id: number }[]
  ).map((r) => r.id);
  let named = 0;
  for (const batch of chunk(unnamed, 1000)) named += await resolveNames(ctx, batch);

  const corps = recalcCorporations(ctx, 100_000);
  const allis = recalcAlliances(ctx, 100_000);
  log(`[seed] done – names=${named}, recalculated corps=${corps} alliances=${allis}`);
}

function participants(ctx: JobContext, col: "corporation_id" | "alliance_id", id: number): number[] {
  return (
    ctx.db.$client
      .prepare(
        `select character_id id, max(time) t from killmail_participants
         where ${col} = ? and character_id is not null group by character_id order by t desc`,
      )
      .all(id) as { id: number }[]
  ).map((r) => r.id);
}
