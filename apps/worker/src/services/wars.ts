import type { EsiWar } from "@evetrace/esi";
import { toSec } from "../lib/util";

export type WarSide = "aggressor" | "defender" | "ally";

export interface WarRow {
  id: number;
  declared: number;
  started: number | null;
  finished: number | null;
  retracted: number | null;
  mutual: boolean;
  openForAllies: boolean;
  aggressorIsk: number;
  aggressorShips: number;
  defenderIsk: number;
  defenderShips: number;
}

export interface WarSideRow {
  entityId: number;
  entityType: "corporation" | "alliance";
  side: WarSide;
}

const party = (p: { corporation_id?: number; alliance_id?: number }, side: WarSide): WarSideRow | null =>
  p.alliance_id
    ? { entityId: p.alliance_id, entityType: "alliance", side }
    : p.corporation_id
      ? { entityId: p.corporation_id, entityType: "corporation", side }
      : null;

/** ESI war → one `wars` row and its sides (aggressor, defender, allies; each entity once). */
export function parseWar(w: EsiWar): { war: WarRow; sides: WarSideRow[] } {
  const sides = new Map<number, WarSideRow>();
  for (const s of [
    party(w.aggressor, "aggressor"),
    party(w.defender, "defender"),
    ...(w.allies ?? []).map((a) => party(a, "ally")),
  ])
    if (s && !sides.has(s.entityId)) sides.set(s.entityId, s);
  return {
    war: {
      id: w.id,
      declared: toSec(w.declared),
      started: w.started ? toSec(w.started) : null,
      finished: w.finished ? toSec(w.finished) : null,
      retracted: w.retracted ? toSec(w.retracted) : null,
      mutual: w.mutual,
      openForAllies: w.open_for_allies,
      aggressorIsk: w.aggressor.isk_destroyed ?? 0,
      aggressorShips: w.aggressor.ships_killed ?? 0,
      defenderIsk: w.defender.isk_destroyed ?? 0,
      defenderShips: w.defender.ships_killed ?? 0,
    },
    sides: [...sides.values()],
  };
}
