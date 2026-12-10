/** Subset of ESI response shapes used by evetrace. */

export interface EsiCharacter {
  name: string;
  corporation_id: number;
  alliance_id?: number;
  faction_id?: number;
  birthday: string;
  gender: string;
  race_id: number;
  bloodline_id: number;
  security_status?: number;
  title?: string;
  description?: string;
}

export interface EsiCorpHistoryEntry {
  record_id: number;
  corporation_id: number;
  start_date: string;
  is_deleted?: boolean;
}

export interface EsiAffiliation {
  character_id: number;
  corporation_id: number;
  alliance_id?: number;
  faction_id?: number;
}

export interface EsiCorporation {
  name: string;
  ticker: string;
  member_count: number;
  ceo_id: number;
  creator_id: number;
  alliance_id?: number;
  faction_id?: number;
  date_founded?: string;
  home_station_id?: number;
  tax_rate: number;
  war_eligible?: boolean;
  url?: string;
  description?: string;
}

export interface EsiAllianceHistoryEntry {
  record_id: number;
  alliance_id?: number;
  start_date: string;
  is_deleted?: boolean;
}

export interface EsiAlliance {
  name: string;
  ticker: string;
  creator_id: number;
  creator_corporation_id: number;
  executor_corporation_id?: number;
  date_founded: string;
  faction_id?: number;
}

/** POST /universe/ids/: only the categories that matched are present. */
export interface EsiIds {
  characters?: { id: number; name: string }[];
  corporations?: { id: number; name: string }[];
  alliances?: { id: number; name: string }[];
}

/** One side of a war: a corporation or an alliance, with what it has destroyed so far. */
export interface EsiWarSide {
  corporation_id?: number;
  alliance_id?: number;
  isk_destroyed: number;
  ships_killed: number;
}

/** GET /wars/{war_id}/ */
export interface EsiWar {
  id: number;
  declared: string;
  started?: string;
  finished?: string;
  retracted?: string;
  mutual: boolean;
  open_for_allies: boolean;
  aggressor: EsiWarSide;
  defender: EsiWarSide;
  allies?: { corporation_id?: number; alliance_id?: number }[];
}

export interface EsiName {
  id: number;
  name: string;
  category:
    | "alliance"
    | "character"
    | "constellation"
    | "corporation"
    | "inventory_type"
    | "region"
    | "solar_system"
    | "station"
    | "faction";
}

export interface EsiKillmailParticipantRaw {
  character_id?: number;
  corporation_id?: number;
  alliance_id?: number;
  faction_id?: number;
  ship_type_id?: number;
  weapon_type_id?: number;
  damage_done?: number;
  damage_taken?: number;
  final_blow?: boolean;
  security_status?: number;
  /** Victim only: fitted modules, cargo and drones. */
  items?: { item_type_id: number; flag: number; quantity_destroyed?: number; quantity_dropped?: number }[];
}

export interface EsiKillmailRaw {
  killmail_id: number;
  killmail_time: string;
  solar_system_id: number;
  war_id?: number;
  victim: EsiKillmailParticipantRaw;
  attackers: EsiKillmailParticipantRaw[];
}

export interface EsiStatus {
  players: number;
  server_version: string;
  start_time: string;
  vip?: boolean;
}

/** GET /characters/{id}/skills/ (scope esi-skills.read_skills.v1); only the totals are used. */
export interface EsiSkills {
  total_sp: number;
  unallocated_sp?: number;
}
