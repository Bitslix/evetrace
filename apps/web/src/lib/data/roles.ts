import "server-only";
import { classifyRole, nameHint, type PilotRole, type PvpStats, type RoleKillmail } from "@evetrace/analysis";
import { all } from "./db";

/** Killmails read, newest first: enough for every pilot this is about, cheap for the rest. */
const LIMIT = 500;

export interface RoleEvidenceView {
  killmailId: number;
  time: number;
  shipName: string | null;
  moduleName: string | null;
  systemName: string | null;
}

export interface PilotRoleView {
  role: PilotRole;
  evidence: RoleEvidenceView[];
  matching: number;
  losses: number;
  kills: number;
  /** The word of the name that points to the role too, or null. */
  nameWord: string | null;
  /** Losses read whose fit is not stored yet (the skill estimate fetches them): the verdict may still change. */
  missingFits: number;
}

interface Row {
  id: number;
  time: number;
  is_victim: number;
  ship_type_id: number | null;
  ship_group_id: number | null;
  victim_fit: string | null;
  security: number | null;
  system_name: string | null;
}

/**
 * What the pilot's losses and name say they do (cyno alt, scout, bubble alt, …), from our own
 * killmails and the fits stored on them. Fits missing on older losses come in with the skill
 * estimate, which the character page queues anyway.
 */
export function getPilotRole(id: number, name: string | null, stats: PvpStats | null): PilotRoleView | null {
  const rows = all<Row>(
    `select k.id, p.time, p.is_victim, p.ship_type_id, t.group_id ship_group_id, k.victim_fit,
       s.security, s.name system_name
     from killmail_participants p
     join killmails k on k.id = p.killmail_id
     left join sde_types t on t.id = p.ship_type_id
     left join sde_systems s on s.id = k.solar_system_id
     where p.character_id = ?
     order by p.time desc, p.killmail_id desc
     limit ?`,
    id,
    LIMIT,
  );
  if (!rows.some((r) => r.is_victim) && !nameHint(name)) return null;

  const fits = new Map<number, number[]>();
  for (const r of rows)
    if (r.is_victim && r.victim_fit)
      fits.set(
        r.id,
        r.victim_fit
          .split(",")
          .map(Number)
          .filter((n) => n > 0),
      );
  const typeIds = [...new Set([...fits.values()].flat())];
  const types = new Map(
    typeIds.length
      ? all<{ id: number; group_id: number; name: string }>(
          `select id, group_id, name from sde_types where id in (${typeIds.map(() => "?").join(",")})`,
          ...typeIds,
        ).map((t) => [t.id, t])
      : [],
  );

  const killmails: RoleKillmail[] = rows.map((r) => ({
    id: r.id,
    time: r.time,
    isLoss: Boolean(r.is_victim),
    shipTypeId: r.ship_type_id,
    shipGroupId: r.ship_group_id,
    fit:
      r.is_victim && r.victim_fit !== null
        ? (fits.get(r.id) ?? []).flatMap((typeId) => {
            const t = types.get(typeId);
            return t ? [{ typeId, groupId: t.group_id }] : [];
          })
        : null,
    security: r.security,
  }));
  const verdict = classifyRole(killmails, stats?.totals.shipsDestroyed ?? null, name);
  if (!verdict) return null;

  const shipIds = verdict.evidence.flatMap((e) => (e.shipTypeId ? [e.shipTypeId] : []));
  const shipNames = new Map(
    shipIds.length
      ? all<{ id: number; name: string }>(
          `select id, name from sde_types where id in (${shipIds.map(() => "?").join(",")})`,
          ...shipIds,
        ).map((t) => [t.id, t.name])
      : [],
  );
  const byId = new Map(rows.map((r) => [r.id, r]));
  return {
    ...verdict,
    missingFits: rows.filter((r) => r.is_victim && r.victim_fit === null).length,
    evidence: verdict.evidence.map((e) => ({
      killmailId: e.killmailId,
      time: e.time,
      shipName: e.shipTypeId ? (shipNames.get(e.shipTypeId) ?? null) : null,
      moduleName: e.moduleTypeId ? (types.get(e.moduleTypeId)?.name ?? null) : null,
      systemName: byId.get(e.killmailId)?.system_name ?? null,
    })),
  };
}
