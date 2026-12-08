import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { getAltCandidates, sharedKills } from "./alts";
import { all } from "./db";

export interface NetworkNode {
  id: number;
  name: string | null;
  role: "main" | "alt" | "copilot" | "both";
  /** alt score (0–100) */
  score: number;
  sharedKills: number;
}

export interface NetworkEdge {
  a: number;
  b: number;
  kind: "alt" | "copilot";
  weight: number;
}

export interface Network {
  nodes: NetworkNode[];
  edges: NetworkEdge[];
  copilots: { id: number; name: string | null; corpName: string | null; shared: number }[];
  opponents: { id: number; name: string | null; corpName: string | null; kills: number; losses: number }[];
}

const list = (ids: number[]) => ids.map(() => "?").join(",") || "null";

export async function getCharacterNetwork(id: number): Promise<Network> {
  "use cache";
  cacheLife("minutes");
  cacheTag(`character:${id}`);

  const alts = (await getAltCandidates(id)).filter((a) => a.score >= 20).slice(0, 12);
  const shared = sharedKills(id, null, 15);
  const ids = [...new Set([...alts.map((a) => a.id), ...shared.keys()])];
  const names = new Map(
    all<{ id: number; name: string | null; corpName: string | null }>(
      `select c.id, c.name, co.name corpName from characters c left join corporations co on co.id = c.corporation_id
       where c.id in (${list([id, ...ids])})`,
      id,
      ...ids,
    ).map((r) => [r.id, r]),
  );

  const nodes: NetworkNode[] = [
    { id, name: names.get(id)?.name ?? null, role: "main", score: 100, sharedKills: 0 },
  ];
  for (const cid of ids) {
    const alt = alts.find((a) => a.id === cid);
    const k = shared.get(cid) ?? 0;
    nodes.push({
      id: cid,
      name: names.get(cid)?.name ?? null,
      role: alt && k ? "both" : alt ? "alt" : "copilot",
      score: alt?.score ?? 0,
      sharedKills: k,
    });
  }
  const edges: NetworkEdge[] = [];
  for (const a of alts) edges.push({ a: id, b: a.id, kind: "alt", weight: a.score });
  for (const [cid, k] of shared) edges.push({ a: id, b: cid, kind: "copilot", weight: k });
  // Links between the other nodes (they also fly together).
  if (ids.length > 1)
    for (const r of all<{ a: number; b: number; n: number }>(
      `select char_a a, char_b b, shared_kills n from copilot_pairs
       where char_a in (${list(ids)}) and char_b in (${list(ids)}) and shared_kills >= 2`,
      ...ids,
      ...ids,
    ))
      edges.push({ a: r.a, b: r.b, kind: "copilot", weight: r.n });

  const copilots = [...shared].map(([cid, n]) => ({
    id: cid,
    name: names.get(cid)?.name ?? null,
    corpName: names.get(cid)?.corpName ?? null,
    shared: n,
  }));

  // Who they shoot and who shoots them.
  const opp = new Map<number, { kills: number; losses: number }>();
  for (const r of all<{ other: number; kills: number; losses: number }>(
    `select v.character_id other, count(*) kills, 0 losses
     from killmail_participants me join killmail_participants v on v.killmail_id = me.killmail_id and v.is_victim = 1
     where me.character_id = ? and me.is_victim = 0 and v.character_id is not null group by v.character_id
     union all
     select a.character_id, 0, count(*)
     from killmail_participants me join killmail_participants a on a.killmail_id = me.killmail_id and a.is_victim = 0
     where me.character_id = ? and me.is_victim = 1 and a.character_id is not null group by a.character_id`,
    id,
    id,
  )) {
    const o = opp.get(r.other) ?? { kills: 0, losses: 0 };
    o.kills += r.kills;
    o.losses += r.losses;
    opp.set(r.other, o);
  }
  const top = [...opp].sort((x, y) => y[1].kills + y[1].losses - (x[1].kills + x[1].losses)).slice(0, 12);
  const oppNames = new Map(
    all<{ id: number; name: string | null; corpName: string | null }>(
      `select c.id, c.name, co.name corpName from characters c left join corporations co on co.id = c.corporation_id
       where c.id in (${list(top.map((t) => t[0]))})`,
      ...top.map((t) => t[0]),
    ).map((r) => [r.id, r]),
  );
  const opponents = top.map(([oid, v]) => ({
    id: oid,
    name: oppNames.get(oid)?.name ?? null,
    corpName: oppNames.get(oid)?.corpName ?? null,
    ...v,
  }));

  return { nodes, edges, copilots, opponents };
}
