/**
 * Ships whose renders the board shows as photographs, one pool per theme: a page shows one of its
 * pool at random, so the same picture does not greet every visit. Every id is a published ship with
 * a render on the EVE image server (checked against ESI, December 2026).
 */
export interface Ship {
  typeId: number;
  name: string;
}

export interface ShipPool {
  /** Ship class, after the name in captions ("Nyx supercarrier"). */
  kind: string;
  ships: readonly Ship[];
}

const ships = (entries: [typeId: number, name: string][]): Ship[] =>
  entries.map(([typeId, name]) => ({ typeId, name }));

/** Who moved this week: the big movers. */
export const SUPERCARRIERS: ShipPool = {
  kind: "supercarrier",
  ships: ships([
    [23913, "Nyx"],
    [23919, "Aeon"],
    [23917, "Wyvern"],
    [22852, "Hel"],
    [3514, "Revenant"],
    [42125, "Vendetta"],
  ]),
};

/** Alliances: the flagships. */
export const TITANS: ShipPool = {
  kind: "titan",
  ships: ships([
    [11567, "Avatar"],
    [671, "Erebus"],
    [3764, "Leviathan"],
    [23773, "Ragnarok"],
    [42126, "Vanquisher"],
    [42241, "Molok"],
    [45649, "Komodo"],
    [78576, "Azariel"],
  ]),
};

/** Corporations: the line ships every corp fields. */
export const BATTLESHIPS: ShipPool = {
  kind: "battleship",
  ships: ships([
    [638, "Raven"],
    [639, "Tempest"],
    [640, "Scorpion"],
    [641, "Megathron"],
    [642, "Apocalypse"],
    [643, "Armageddon"],
    [644, "Typhoon"],
    [645, "Dominix"],
    [24688, "Rokh"],
    [24690, "Hyperion"],
    [24692, "Abaddon"],
    [24694, "Maelstrom"],
    [17636, "Raven Navy Issue"],
    [17728, "Megathron Navy Issue"],
    [17726, "Apocalypse Navy Issue"],
    [32311, "Typhoon Fleet Issue"],
    [17738, "Machariel"],
    [17736, "Nightmare"],
    [17740, "Vindicator"],
    [17918, "Rattlesnake"],
    [17920, "Bhaalgorn"],
    [33820, "Barghest"],
    [33472, "Nestor"],
    [47271, "Leshak"],
    [47466, "Praxis"],
    [54733, "Thunderchild"],
  ]),
};

/** Biomassed: what is left of a pilot. */
export const CAPSULES: ShipPool = {
  kind: "capsule",
  ships: ships([
    [670, "Capsule"],
    [33328, "Genolution 'Auroral'"],
  ]),
};

/** New corporations: the ships new pilots start out in. */
export const STARTER_SHIPS: ShipPool = {
  kind: "starter ship",
  ships: ships([
    [32880, "Venture"],
    [33697, "Prospect"],
    [37135, "Endurance"],
    [601, "Ibis"],
    [596, "Impairor"],
    [588, "Reaper"],
    [606, "Velator"],
  ]),
};
