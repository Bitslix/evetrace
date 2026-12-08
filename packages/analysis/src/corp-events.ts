/**
 * Mass-movement detection: many members leaving a corporation for the *same* destination
 * (or arriving from the same source) within a short window usually means a corp merger,
 * a recruitment raid, a split or an alt farm moving as a block.
 */

export interface Transition {
  characterId: number;
  /** Corporation the character left. */
  fromCorpId: number;
  /** Corporation the character joined next. */
  toCorpId: number;
  /** Unix seconds of the move (end of the old stint = start of the new one). */
  at: number;
}

export interface MassMove {
  type: "mass_exodus" | "mass_join";
  /** Corporation the event belongs to (left corp for exodus, joined corp for mass join). */
  corporationId: number;
  /** The other side: destination for exodus, source for mass join. */
  otherCorpId: number;
  start: number;
  end: number;
  characterIds: number[];
}

export interface MassMoveOptions {
  /** Moves within this many seconds of the first move form one event. */
  windowSeconds?: number;
  /** Minimum number of characters for an event (floor; see `requiredCount`). */
  minCount?: number;
  /** Corporations never considered as "other side" (NPC corps, Doomheim). */
  ignoreCorp?: (corpId: number) => boolean;
  /**
   * Characters a candidate event (already ≥ minCount) needs to count, e.g. scaled by the
   * corporation's size at that time. Defaults to minCount.
   */
  requiredCount?: (candidate: Omit<MassMove, "characterIds"> & { count: number }) => number;
}

const DEFAULTS = { windowSeconds: 3 * 86_400, minCount: 5 };

/** Share of a corporation that has to move as one block to count as a mass move. */
export const MASS_MOVE_SHARE = 0.5;

/**
 * Characters needed for a mass move in a corporation of `size` members: half the corp,
 * but never fewer than `floor` (5 of 10, 50 of 100, 750 of 1,500 …).
 */
export function massMoveThreshold(size: number, floor = DEFAULTS.minCount, share = MASS_MOVE_SHARE): number {
  return Math.max(floor, Math.ceil(size * share));
}

/**
 * Cluster moves per (corp, other corp) pair. A cluster starts at a move and absorbs every
 * following move up to `windowSeconds` after its first one.
 */
export function detectMassMoves(transitions: Transition[], options: MassMoveOptions = {}): MassMove[] {
  const windowSeconds = options.windowSeconds ?? DEFAULTS.windowSeconds;
  const minCount = options.minCount ?? DEFAULTS.minCount;
  const ignore = options.ignoreCorp ?? (() => false);

  const groups = new Map<
    string,
    { type: MassMove["type"]; corp: number; other: number; moves: Transition[] }
  >();
  const add = (type: MassMove["type"], corp: number, other: number, t: Transition) => {
    const key = `${type}:${corp}:${other}`;
    let g = groups.get(key);
    if (!g) {
      g = { type, corp, other, moves: [] };
      groups.set(key, g);
    }
    g.moves.push(t);
  };
  for (const t of transitions) {
    if (t.fromCorpId === t.toCorpId) continue;
    if (!ignore(t.toCorpId) && !ignore(t.fromCorpId)) {
      add("mass_exodus", t.fromCorpId, t.toCorpId, t);
      add("mass_join", t.toCorpId, t.fromCorpId, t);
    }
  }

  const out: MassMove[] = [];
  for (const g of groups.values()) {
    if (g.moves.length < minCount) continue;
    g.moves.sort((a, b) => a.at - b.at);
    let i = 0;
    while (i < g.moves.length) {
      const first = g.moves[i] as Transition;
      let j = i;
      while (j + 1 < g.moves.length && (g.moves[j + 1] as Transition).at - first.at <= windowSeconds) j++;
      const cluster = g.moves.slice(i, j + 1);
      const chars = [...new Set(cluster.map((m) => m.characterId))];
      const candidate = {
        type: g.type,
        corporationId: g.corp,
        otherCorpId: g.other,
        start: first.at,
        end: (cluster[cluster.length - 1] as Transition).at,
      };
      if (
        chars.length >= minCount &&
        chars.length >= (options.requiredCount?.({ ...candidate, count: chars.length }) ?? minCount)
      )
        out.push({ ...candidate, characterIds: chars });
      i = j + 1;
    }
  }
  return out.sort((a, b) => a.start - b.start);
}
