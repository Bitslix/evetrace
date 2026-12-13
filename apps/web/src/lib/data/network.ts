import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { getCharacterAlts, sharedKills } from "./alts";
import { all } from "./db";

export interface NetworkNode {
  id: number;
  name: string | null;
  /** linked: a possible alt of one of the main's candidates, not on its own signals with the main. */
  role: "main" | "alt" | "copilot" | "both" | "linked";
  /** alt score (0–100); for a linked node the score of its direct pair with the main */
  score: number;
  /** For a linked node: the candidates it hangs on. */
  via?: { id: number; name: string | null; toMain: number; toLinked: number }[];
  sharedKills: number;
}

export interface NetworkEdge {
  a: number;
  b: number;
  /** chain: alt signal between a candidate and a linked node */
  kind: "alt" | "copilot" | "chain";
  weight: number;
}

export interface Network {
  nodes: NetworkNode[];
  edges: NetworkEdge[];
  copilots: { id: number; name: string | null; corpName: string | null; shared: number }[];
  opponents: { id: number; name: string | null; corpName: string | null; kills: number; losses: number }[];
}

const list = (ids: number[]) => ids.map(() => "?").join(",") || "null";

/**
 * Alt candidates, co-pilots and opponents of a character as a graph. The alt part comes from the
 * worker's stored scoring (see getCharacterAlts); `altsAt` is its time and `killsAt` the time of
 * the last killmail pull from zKillboard, so a fresh scoring or pull gets a fresh graph. Without a
 * stored scoring the alt part is empty.
 */
export async function getCharacterNetwork(
  id: number,
  altsAt: number | null,
  killsAt: number,
): Promise<Network> {
  "use cache";
  cacheTag(`character:${id}`);
  void altsAt;
  void killsAt;

  const stored = getCharacterAlts(id, false);
  const scored = stored.status === "ready" ? stored.data : { candidates: [], linked: [] };
  const alts = scored.candidates.slice(0, 12);
  const shared = sharedKills(id, null, 15);
  // Chains hang on the candidates shown; only those with at least one of them in the graph.
  const shown = new Set(alts.map((a) => a.id));
  const linked = scored.linked
    .map((l) => ({ ...l, via: l.via.filter((v) => shown.has(v.id)) }))
    .filter((l) => l.via.length)
    .slice(0, 8);
  const ids = [...new Set([...alts.map((a) => a.id), ...linked.map((l) => l.id), ...shared.keys()])];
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
    const link = linked.find((l) => l.id === cid);
    const k = shared.get(cid) ?? 0;
    nodes.push({
      id: cid,
      name: names.get(cid)?.name ?? null,
      role: alt && k ? "both" : alt ? "alt" : link ? "linked" : "copilot",
      score: alt?.score ?? link?.direct ?? 0,
      sharedKills: k,
      ...(link && !alt ? { via: link.via } : {}),
    });
  }
  const edges: NetworkEdge[] = [];
  for (const a of alts) edges.push({ a: id, b: a.id, kind: "alt", weight: a.score });
  for (const l of linked)
    for (const v of l.via) edges.push({ a: v.id, b: l.id, kind: "chain", weight: v.toLinked });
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

  const network = { nodes, edges, copilots, opponents };
  // Pilots not named yet get their name within a minute: cache only briefly until then.
  if (hasUnnamed(network)) cacheLife("seconds");
  else cacheLife("minutes");
  return network;
}

/** Someone in the graph or the lists is still a bare id. */
export function hasUnnamed(n: Network): boolean {
  return [...n.nodes, ...n.copilots, ...n.opponents].some((x) => !x.name);
}
