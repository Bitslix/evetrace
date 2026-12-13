import type { Network } from "@/lib/data/network";

/** Someone in the network graph or its lists is still a bare id (name being fetched). */
export function hasUnnamed(n: Network): boolean {
  return [...n.nodes, ...n.copilots, ...n.opponents].some((x) => !x.name);
}
