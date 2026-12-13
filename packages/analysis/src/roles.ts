/**
 * What a pilot with few kills flies: a cyno alt, a scout on a gate, a bubble alt, a ganker's scanner
 * or an explorer, read from the ships and fitted modules on their losses. Ship and module groups
 * (SDE groupID) rather than type ids, so new hulls and module variants count without a change.
 * A scout who never died leaves no trace: without a loss there is no verdict.
 */

/** Ship groups. */
const CAPSULE = 29;
const COVERT_OPS = 830;
const INTERCEPTOR = 831;
const ZEPHYR = 1022;
const INTERDICTOR = 541;
const HIC = 894;
/** Haulers, bombers and Black Ops fit cloaks for their own job, not to watch a gate. */
const CLOAK_NOT_SCOUT = new Set([28, 380, 513, 902, 941, 1202, 834, 898, 463, 543, 1283]);

/** Module groups. */
const CYNO = 658;
const CLOAK = 330;
const PROBE_LAUNCHER = 481;
const ANALYZER = 538;
const CARGO_SCANNER = 47;
const SHIP_SCANNER = 48;
const BUBBLE_LAUNCHER = 589;
const BUBBLE_GENERATOR = 899;

/** Cynosural field generators by type: the kind of cyno says whose jump it is for. */
const COVERT_CYNO = 28646;
const INDUSTRIAL_CYNO = 52694;

/** Highsec starts at 0.45 (rounded 0.5). */
const HIGHSEC = 0.45;

/** Most kills a scout, cyno or scanner alt may have; more and it is a pilot who also fights. */
const ALT_MAX_KILLS = 5;
/** Most kills of a pilot whose name says scout and whose losses show one. */
const NAMED_SCOUT_MAX_KILLS = 25;
/** Most kills for an explorer. */
const EXPLORER_MAX_KILLS = 2;
/** Share of non-capsule losses in scout ships or with a cloak. */
const SCOUT_SHARE = 0.6;
/** Evidence killmails kept for the tooltip. */
const MAX_EVIDENCE = 3;

export interface FittedModule {
  typeId: number;
  groupId: number;
}

export interface RoleKillmail {
  id: number;
  time: number;
  isLoss: boolean;
  /** The pilot's own ship: the lost one, or the one they flew on a kill. */
  shipTypeId: number | null;
  shipGroupId: number | null;
  /** Fitted modules of a loss; null when the fit is not known (yet). Ignored on kills. */
  fit: FittedModule[] | null;
  security: number | null;
}

export type PilotRole =
  | "cyno"
  | "covert-cyno"
  | "industrial-cyno"
  | "ganker-scout"
  | "bubble"
  | "scout"
  | "explorer";

export interface RoleEvidence {
  killmailId: number;
  time: number;
  shipTypeId: number | null;
  /** The module that gave it away; null when the hull alone did. */
  moduleTypeId: number | null;
}

export interface RoleVerdict {
  role: PilotRole;
  /** Newest first, at most MAX_EVIDENCE. */
  evidence: RoleEvidence[];
  /** Losses that show the role, of `losses` (capsules left out). */
  matching: number;
  losses: number;
  kills: number;
  /** The word of the pilot's name that points to the role too ("Cyno", "Scout2"), or null. */
  nameWord: string | null;
}

export const ROLE_LABEL: Record<PilotRole, string> = {
  cyno: "Possible cyno alt",
  "covert-cyno": "Possible covert cyno alt",
  "industrial-cyno": "Possible industrial cyno alt",
  "ganker-scout": "Possible ganker scout",
  bubble: "Possible bubble alt",
  scout: "Possible scout",
  explorer: "Possible explorer",
};

export const ROLE_DESCRIPTION: Record<PilotRole, string> = {
  cyno: "Loses ships with a cynosural field generator fitted and hardly kills anything: lights cynos so capitals can jump in.",
  "covert-cyno":
    "Loses ships with a covert cynosural field generator fitted and hardly kills anything: lights covert cynos for Black Ops drops.",
  "industrial-cyno":
    "Loses ships with an industrial cynosural field generator fitted: lights cynos for jump freighters and other industrial jumps.",
  "ganker-scout":
    "Lost a ship with a cargo or ship scanner in highsec and hardly kills anything: scans haulers for suicide gankers.",
  bubble:
    "Flies interdictors or heavy interdictors with a warp bubble on most of their killmails: holds targets on the gate for a fleet.",
  scout:
    "Loses covert ops ships, interceptors or cloaked ships and hardly kills anything: watches gates and systems and reports who comes through.",
  explorer: "Lost a ship with scan probes and a data or relic analyzer: runs exploration sites.",
};

/** The roles a name can point to. */
export type NamedRole = "cyno" | "scout";

/** For a verdict from the name alone: what such a pilot does. */
export const NAMED_ROLE_DESCRIPTION: Record<NamedRole, string> = {
  cyno: "A cyno alt lights cynosural fields so capitals can jump in.",
  scout: "A scout watches gates and systems and reports who comes through.",
};

/**
 * "Cyno" or "Scout" in a part of the name after the first ("Bob Cyno", "Jane Scout2"): pilots
 * often name an alt for its job. The first part alone is a given name and says nothing.
 */
export function nameHint(name: string | null | undefined): { role: NamedRole; word: string } | null {
  const words = (name ?? "").trim().split(/\s+/).slice(1);
  for (const role of ["cyno", "scout"] as const) {
    const word = words.find((w) => w.toLowerCase().includes(role));
    if (word) return { role, word };
  }
  return null;
}

const NAMED: Record<NamedRole, readonly PilotRole[]> = {
  cyno: ["cyno", "covert-cyno", "industrial-cyno"],
  scout: ["scout", "ganker-scout"],
};

const has = (fit: FittedModule[] | null, group: number) => fit?.some((m) => m.groupId === group) ?? false;
const find = (fit: FittedModule[] | null, groups: readonly number[]) =>
  fit?.find((m) => groups.includes(m.groupId)) ?? null;

function evidence(kms: { km: RoleKillmail; module: FittedModule | null }[]): RoleEvidence[] {
  return [...kms]
    .sort((a, b) => b.km.time - a.km.time || b.km.id - a.km.id)
    .slice(0, MAX_EVIDENCE)
    .map(({ km, module }) => ({
      killmailId: km.id,
      time: km.time,
      shipTypeId: km.shipTypeId,
      moduleTypeId: module?.typeId ?? null,
    }));
}

function cynoKind(typeId: number): PilotRole {
  if (typeId === COVERT_CYNO) return "covert-cyno";
  if (typeId === INDUSTRIAL_CYNO) return "industrial-cyno";
  return "cyno";
}

/**
 * The role a pilot's losses point to, or null. `lifetimeKills` is zKillboard's lifetime count when
 * known; our own table may hold fewer. The first rule that fits wins: cyno, ganker scout, bubble,
 * scout, explorer. A name with "Cyno" or "Scout" in it (see nameHint) lowers the bar for that role,
 * and alone makes a verdict for a pilot who hardly kills: a cyno alt who never died has no loss.
 */
export function classifyRole(
  killmails: readonly RoleKillmail[],
  lifetimeKills?: number | null,
  name?: string | null,
): RoleVerdict | null {
  const hint = nameHint(name);
  const losses = killmails.filter((k) => k.isLoss && k.shipGroupId !== CAPSULE);
  if (losses.length === 0 && !hint) return null;
  const ownKills = killmails.filter((k) => !k.isLoss);
  const kills = Math.max(lifetimeKills ?? 0, ownKills.length);
  const verdict = (
    role: PilotRole,
    hits: { km: RoleKillmail; module: FittedModule | null }[],
  ): RoleVerdict => ({
    role,
    evidence: evidence(hits),
    matching: hits.length,
    losses: losses.length,
    kills,
    nameWord: hint && NAMED[hint.role].includes(role) ? hint.word : null,
  });

  // Cyno: a generator on at least half the losses, or on any loss of a pilot who hardly kills or
  // whose name says cyno.
  const cynos = losses.flatMap((km) => {
    const module = find(km.fit, [CYNO]);
    return module ? [{ km, module }] : [];
  });
  if (
    cynos.length > 0 &&
    (cynos.length * 2 >= losses.length || kills <= ALT_MAX_KILLS || hint?.role === "cyno")
  ) {
    // The kind seen most often; on a tie the one seen last (a Map keeps the newest-first order).
    const counts = new Map<PilotRole, number>();
    for (const c of [...cynos].sort((a, b) => b.km.time - a.km.time)) {
      const k = cynoKind(c.module.typeId);
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    let kind: PilotRole = "cyno";
    let top = 0;
    for (const [k, n] of counts)
      if (n > top) {
        kind = k;
        top = n;
      }
    return verdict(
      kind,
      cynos.filter((c) => cynoKind(c.module.typeId) === kind),
    );
  }

  if (kills <= ALT_MAX_KILLS) {
    const scanners = losses.flatMap((km) => {
      const module = find(km.fit, [CARGO_SCANNER, SHIP_SCANNER]);
      return module && (km.security ?? -1) >= HIGHSEC ? [{ km, module }] : [];
    });
    if (scanners.length > 0) return verdict("ganker-scout", scanners);
  }

  // Bubble alt: an interdictor or HIC lost with a bubble, and most kills made in one.
  const bubbles = losses.flatMap((km) => {
    const module =
      km.shipGroupId === INTERDICTOR || km.shipGroupId === HIC
        ? find(km.fit, [BUBBLE_LAUNCHER, BUBBLE_GENERATOR])
        : null;
    return module ? [{ km, module }] : [];
  });
  const dictorKills = ownKills.filter((k) => k.shipGroupId === INTERDICTOR || k.shipGroupId === HIC).length;
  if (
    bubbles.length > 0 &&
    (ownKills.length === 0 ? kills <= ALT_MAX_KILLS : dictorKills * 2 >= ownKills.length)
  )
    return verdict("bubble", bubbles);

  // Scout: most losses in scout ships; with "Scout" in the name any such loss, and a few more kills.
  const namedScout = hint?.role === "scout";
  const explores = losses.some((km) => has(km.fit, ANALYZER));
  if (kills <= (namedScout ? NAMED_SCOUT_MAX_KILLS : ALT_MAX_KILLS) && !explores) {
    const scouts = losses.flatMap((km) => {
      const g = km.shipGroupId;
      if (g === COVERT_OPS || g === INTERCEPTOR || g === ZEPHYR)
        return [{ km, module: find(km.fit, [CLOAK]) }];
      const cloak = g !== null && !CLOAK_NOT_SCOUT.has(g) ? find(km.fit, [CLOAK]) : null;
      return cloak ? [{ km, module: cloak }] : [];
    });
    if (scouts.length > 0 && (namedScout || scouts.length >= SCOUT_SHARE * losses.length))
      return verdict("scout", scouts);
  }

  if (kills <= EXPLORER_MAX_KILLS) {
    const sites = losses.flatMap((km) =>
      has(km.fit, PROBE_LAUNCHER) && has(km.fit, ANALYZER) ? [{ km, module: find(km.fit, [ANALYZER]) }] : [],
    );
    if (sites.length > 0) return verdict("explorer", sites);
  }

  // The name alone, for a pilot who hardly kills: no evidence killmail.
  if (hint && kills <= ALT_MAX_KILLS) return verdict(hint.role, []);
  return null;
}
