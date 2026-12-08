import type { Db } from "@evetrace/db";
import type { EsiKillmailRaw } from "@evetrace/esi";
import { ensureAffiliations } from "../lib/entities";
import { toSec } from "../lib/util";
import { isFittedFlag, noteOmegaEvidence } from "./omega";

export type EsiKillmail = EsiKillmailRaw;

export interface ZkbMeta {
  hash: string;
  totalValue?: number;
  npc?: boolean;
  solo?: boolean;
}

/** Above this many attackers co-pilot pairs are skipped (blobs say little about who flies together). */
const MAX_COPILOT_ATTACKERS = 50;

/**
 * Store a killmail with all participants and fold it into the activity aggregates
 * (activity_hourly / activity_monthly / copilot_pairs) in the same transaction.
 * Idempotent: an already known killmail is ignored. Returns newly discovered character ids.
 */
export function ingestKillmail(
  db: Db,
  km: EsiKillmail,
  zkb: ZkbMeta,
): { inserted: boolean; newCharacters: number[] } {
  const c = db.$client;
  const time = toSec(km.killmail_time);
  const value = zkb.totalValue ?? 0;
  const participants = [km.victim, ...km.attackers];
  const fitted = fittedTypeIds(km);
  const victimFit = encodeFit(fitted);

  const { characters: newCharacters } = ensureAffiliations(
    db,
    participants.map((p) => ({
      characterId: p.character_id,
      corporationId: p.corporation_id,
      allianceId: p.alliance_id,
    })),
  );

  const inserted = c.transaction(() => {
    const r = c
      .prepare(
        `insert into killmails (id, hash, time, solar_system_id, victim_ship_type_id, total_value, is_npc, is_solo,
           attacker_count, war_id, victim_fit, aggregated)
         values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1) on conflict(id) do nothing`,
      )
      .run(
        km.killmail_id,
        zkb.hash,
        time,
        km.solar_system_id,
        km.victim.ship_type_id ?? null,
        value,
        zkb.npc ? 1 : 0,
        zkb.solo ? 1 : 0,
        km.attackers.length,
        km.war_id ?? null,
        victimFit,
      );
    if (r.changes === 0) {
      // Known killmail (backfill, feed replay): fill in the fit if it was stored before fits were.
      c.prepare("update killmails set victim_fit = ? where id = ? and victim_fit is null").run(
        victimFit,
        km.killmail_id,
      );
      return false;
    }

    const part = c.prepare(
      `insert into killmail_participants (killmail_id, slot, character_id, corporation_id, alliance_id, faction_id,
         ship_type_id, weapon_type_id, is_victim, final_blow, damage, time)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    participants.forEach((p, slot) => {
      part.run(
        km.killmail_id,
        slot,
        p.character_id ?? null,
        p.corporation_id ?? null,
        p.alliance_id ?? null,
        p.faction_id ?? null,
        p.ship_type_id ?? null,
        p.weapon_type_id ?? null,
        slot === 0 ? 1 : 0,
        p.final_blow ? 1 : 0,
        slot === 0 ? (p.damage_taken ?? 0) : (p.damage_done ?? 0),
        time,
      );
    });

    // --- aggregates -------------------------------------------------------------------------
    const d = new Date(time * 1000);
    const weekday = d.getUTCDay();
    const hour = d.getUTCHours();
    const month = d.toISOString().slice(0, 7);
    const hourly = c.prepare(
      `insert into activity_hourly (character_id, weekday, hour, kills, losses) values (?, ?, ?, ?, ?)
       on conflict do update set kills = kills + excluded.kills, losses = losses + excluded.losses`,
    );
    const monthly = c.prepare(
      `insert into activity_monthly (character_id, month, kills, losses, isk_destroyed, isk_lost) values (?, ?, ?, ?, ?, ?)
       on conflict do update set kills = kills + excluded.kills, losses = losses + excluded.losses,
         isk_destroyed = isk_destroyed + excluded.isk_destroyed, isk_lost = isk_lost + excluded.isk_lost`,
    );
    const seen = c.prepare(
      `update characters set last_killmail_at = max(coalesce(last_killmail_at, 0), ?),
         priority_tier = case when priority_tier > 1 then 1 else priority_tier end
       where id = ?`,
    );

    const victimId = km.victim.character_id;
    if (victimId) {
      hourly.run(victimId, weekday, hour, 0, 1);
      monthly.run(victimId, month, 0, 1, 0, value);
      seen.run(time, victimId);
    }
    const attackerIds = [...new Set(km.attackers.map((a) => a.character_id).filter((x): x is number => !!x))];
    for (const id of attackerIds) {
      hourly.run(id, weekday, hour, 1, 0);
      monthly.run(id, month, 1, 0, value, 0);
      seen.run(time, id);
    }

    // Omega evidence: ship and weapon of every pilot, plus the victim's fitted modules.
    if (victimId) noteOmegaEvidence(db, victimId, time, km.killmail_id, [km.victim.ship_type_id, ...fitted]);
    for (const a of km.attackers)
      if (a.character_id)
        noteOmegaEvidence(db, a.character_id, time, km.killmail_id, [a.ship_type_id, a.weapon_type_id]);

    if (attackerIds.length > 1 && attackerIds.length <= MAX_COPILOT_ATTACKERS) {
      const pair = c.prepare(
        `insert into copilot_pairs (char_a, char_b, shared_kills, first_seen, last_seen) values (?, ?, 1, ?, ?)
         on conflict do update set shared_kills = shared_kills + 1,
           first_seen = min(first_seen, excluded.first_seen), last_seen = max(last_seen, excluded.last_seen)`,
      );
      const sorted = [...attackerIds].sort((a, b) => a - b);
      for (let i = 0; i < sorted.length; i++)
        for (let j = i + 1; j < sorted.length; j++) pair.run(sorted[i], sorted[j], time, time);
    }
    return true;
  })();

  return { inserted, newCharacters };
}

/** Distinct type ids fitted on the victim (cargo, drone bay etc. excluded), sorted. */
export function fittedTypeIds(km: Pick<EsiKillmail, "victim">): number[] {
  const ids = new Set((km.victim.items ?? []).filter((i) => isFittedFlag(i.flag)).map((i) => i.item_type_id));
  return [...ids].sort((a, b) => a - b);
}

/** `killmails.victim_fit` value: comma separated type ids, '' for an empty fit. */
export const encodeFit = (typeIds: number[]) => typeIds.join(",");

export const decodeFit = (fit: string | null): number[] =>
  fit
    ? fit
        .split(",")
        .map(Number)
        .filter((n) => n > 0)
    : [];
