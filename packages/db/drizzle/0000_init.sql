CREATE TABLE `activity_hourly` (
	`character_id` integer NOT NULL,
	`weekday` integer NOT NULL,
	`hour` integer NOT NULL,
	`kills` integer DEFAULT 0 NOT NULL,
	`losses` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`character_id`, `weekday`, `hour`)
);
--> statement-breakpoint
CREATE TABLE `activity_monthly` (
	`character_id` integer NOT NULL,
	`month` text NOT NULL,
	`kills` integer DEFAULT 0 NOT NULL,
	`losses` integer DEFAULT 0 NOT NULL,
	`isk_destroyed` real DEFAULT 0 NOT NULL,
	`isk_lost` real DEFAULT 0 NOT NULL,
	PRIMARY KEY(`character_id`, `month`)
);
--> statement-breakpoint
CREATE TABLE `alt_candidates` (
	`character_id` integer NOT NULL,
	`candidate_id` integer NOT NULL,
	`score` real NOT NULL,
	`signals_json` text NOT NULL,
	`computed_at` integer NOT NULL,
	PRIMARY KEY(`character_id`, `candidate_id`)
);
--> statement-breakpoint
CREATE INDEX `alt_score_idx` ON `alt_candidates` (`character_id`,`score`);--> statement-breakpoint
CREATE TABLE `copilot_pairs` (
	`char_a` integer NOT NULL,
	`char_b` integer NOT NULL,
	`shared_kills` integer DEFAULT 0 NOT NULL,
	`first_seen` integer NOT NULL,
	`last_seen` integer NOT NULL,
	PRIMARY KEY(`char_a`, `char_b`)
);
--> statement-breakpoint
CREATE INDEX `copilot_b_idx` ON `copilot_pairs` (`char_b`);--> statement-breakpoint
CREATE TABLE `corp_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`corporation_id` integer NOT NULL,
	`type` text NOT NULL,
	`occurred_at` integer NOT NULL,
	`details_json` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `corp_events_corp_idx` ON `corp_events` (`corporation_id`,`occurred_at`);--> statement-breakpoint
CREATE TABLE `kv_cache` (
	`key` text PRIMARY KEY NOT NULL,
	`json` text NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `alliances` (
	`id` integer PRIMARY KEY NOT NULL,
	`name` text,
	`ticker` text,
	`executor_corp_id` integer,
	`creator_id` integer,
	`creator_corp_id` integer,
	`date_founded` integer,
	`faction_id` integer,
	`member_count` integer DEFAULT 0 NOT NULL,
	`corp_count` integer DEFAULT 0 NOT NULL,
	`avg_sec_status` real,
	`is_closed` integer DEFAULT false NOT NULL,
	`needs_recalc` integer DEFAULT true NOT NULL,
	`last_esi_update` integer,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `alliances_name_idx` ON `alliances` (`name`);--> statement-breakpoint
CREATE INDEX `alliances_ticker_idx` ON `alliances` (`ticker`);--> statement-breakpoint
CREATE INDEX `alliances_members_idx` ON `alliances` (`member_count`);--> statement-breakpoint
CREATE INDEX `alliances_esi_update_idx` ON `alliances` (`last_esi_update`);--> statement-breakpoint
CREATE TABLE `characters` (
	`id` integer PRIMARY KEY NOT NULL,
	`name` text,
	`corporation_id` integer,
	`alliance_id` integer,
	`faction_id` integer,
	`birthday` integer,
	`gender` text,
	`race_id` integer,
	`bloodline_id` integer,
	`security_status` real,
	`title` text,
	`is_biomassed` integer DEFAULT false NOT NULL,
	`biomassed_at` integer,
	`history_stale` integer DEFAULT true NOT NULL,
	`priority_tier` integer DEFAULT 2 NOT NULL,
	`last_employment_change` integer,
	`last_esi_update` integer,
	`last_affiliation_check` integer,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `characters_name_idx` ON `characters` (`name`);--> statement-breakpoint
CREATE INDEX `characters_corp_idx` ON `characters` (`corporation_id`);--> statement-breakpoint
CREATE INDEX `characters_alliance_idx` ON `characters` (`alliance_id`);--> statement-breakpoint
CREATE INDEX `characters_esi_update_idx` ON `characters` (`last_esi_update`);--> statement-breakpoint
CREATE INDEX `characters_aff_idx` ON `characters` (`priority_tier`,`last_affiliation_check`);--> statement-breakpoint
CREATE INDEX `characters_history_stale_idx` ON `characters` (`history_stale`);--> statement-breakpoint
CREATE INDEX `characters_birthday_idx` ON `characters` (`birthday`);--> statement-breakpoint
CREATE TABLE `corporations` (
	`id` integer PRIMARY KEY NOT NULL,
	`name` text,
	`ticker` text,
	`alliance_id` integer,
	`faction_id` integer,
	`ceo_id` integer,
	`creator_id` integer,
	`date_founded` integer,
	`home_station_id` integer,
	`tax_rate` real,
	`war_eligible` integer,
	`url` text,
	`description` text,
	`member_count_esi` integer,
	`member_count_tracked` integer DEFAULT 0 NOT NULL,
	`avg_sec_status` real,
	`activity` integer DEFAULT 0 NOT NULL,
	`is_npc` integer DEFAULT false NOT NULL,
	`is_closed` integer DEFAULT false NOT NULL,
	`needs_recalc` integer DEFAULT true NOT NULL,
	`last_esi_update` integer,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `corporations_name_idx` ON `corporations` (`name`);--> statement-breakpoint
CREATE INDEX `corporations_ticker_idx` ON `corporations` (`ticker`);--> statement-breakpoint
CREATE INDEX `corporations_alliance_idx` ON `corporations` (`alliance_id`);--> statement-breakpoint
CREATE INDEX `corporations_members_idx` ON `corporations` (`member_count_esi`);--> statement-breakpoint
CREATE INDEX `corporations_esi_update_idx` ON `corporations` (`last_esi_update`);--> statement-breakpoint
CREATE INDEX `corporations_recalc_idx` ON `corporations` (`needs_recalc`);--> statement-breakpoint
CREATE TABLE `char_corp_history` (
	`record_id` integer PRIMARY KEY NOT NULL,
	`character_id` integer NOT NULL,
	`corporation_id` integer NOT NULL,
	`start_date` integer NOT NULL,
	`end_date` integer,
	`is_deleted` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE INDEX `cch_character_idx` ON `char_corp_history` (`character_id`,`start_date`);--> statement-breakpoint
CREATE INDEX `cch_corp_start_idx` ON `char_corp_history` (`corporation_id`,`start_date`);--> statement-breakpoint
CREATE INDEX `cch_corp_end_idx` ON `char_corp_history` (`corporation_id`,`end_date`);--> statement-breakpoint
CREATE TABLE `corp_alliance_history` (
	`corporation_id` integer NOT NULL,
	`record_id` integer NOT NULL,
	`alliance_id` integer,
	`start_date` integer NOT NULL,
	`end_date` integer,
	`is_deleted` integer DEFAULT false NOT NULL,
	PRIMARY KEY(`corporation_id`, `record_id`)
);
--> statement-breakpoint
CREATE INDEX `cah_alliance_idx` ON `corp_alliance_history` (`alliance_id`,`start_date`);--> statement-breakpoint
CREATE TABLE `entity_changes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` integer NOT NULL,
	`field` text NOT NULL,
	`old_value` text,
	`new_value` text,
	`detected_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `changes_entity_idx` ON `entity_changes` (`entity_type`,`entity_id`,`detected_at`);--> statement-breakpoint
CREATE INDEX `changes_detected_idx` ON `entity_changes` (`detected_at`);--> statement-breakpoint
CREATE TABLE `member_snapshots` (
	`entity_type` text NOT NULL,
	`entity_id` integer NOT NULL,
	`day` text NOT NULL,
	`member_count` integer NOT NULL,
	`corp_count` integer,
	PRIMARY KEY(`entity_type`, `entity_id`, `day`)
);
--> statement-breakpoint
CREATE TABLE `sec_status_snapshots` (
	`character_id` integer NOT NULL,
	`recorded_at` integer NOT NULL,
	`value` real NOT NULL,
	PRIMARY KEY(`character_id`, `recorded_at`)
);
--> statement-breakpoint
CREATE TABLE `esi_etags` (
	`url` text PRIMARY KEY NOT NULL,
	`etag` text NOT NULL,
	`expires_at` integer,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `job_runs` (
	`type` text PRIMARY KEY NOT NULL,
	`last_started_at` integer,
	`last_finished_at` integer,
	`last_status` text,
	`last_error` text,
	`run_count` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `jobs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`type` text NOT NULL,
	`dedupe_key` text,
	`payload` text DEFAULT '{}' NOT NULL,
	`priority` integer DEFAULT 100 NOT NULL,
	`run_at` integer NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`max_attempts` integer DEFAULT 5 NOT NULL,
	`locked_until` integer,
	`last_error` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `jobs_dedupe_key_unique` ON `jobs` (`dedupe_key`);--> statement-breakpoint
CREATE INDEX `jobs_ready_idx` ON `jobs` (`locked_until`,`run_at`,`priority`);--> statement-breakpoint
CREATE INDEX `jobs_type_idx` ON `jobs` (`type`);--> statement-breakpoint
CREATE TABLE `killmail_participants` (
	`killmail_id` integer NOT NULL,
	`slot` integer NOT NULL,
	`character_id` integer,
	`corporation_id` integer,
	`alliance_id` integer,
	`faction_id` integer,
	`ship_type_id` integer,
	`weapon_type_id` integer,
	`is_victim` integer NOT NULL,
	`final_blow` integer DEFAULT false NOT NULL,
	`damage` integer DEFAULT 0 NOT NULL,
	`time` integer NOT NULL,
	PRIMARY KEY(`killmail_id`, `slot`)
);
--> statement-breakpoint
CREATE INDEX `kmp_character_idx` ON `killmail_participants` (`character_id`,`time`);--> statement-breakpoint
CREATE INDEX `kmp_corp_idx` ON `killmail_participants` (`corporation_id`,`time`);--> statement-breakpoint
CREATE INDEX `kmp_alliance_idx` ON `killmail_participants` (`alliance_id`,`time`);--> statement-breakpoint
CREATE TABLE `killmails` (
	`id` integer PRIMARY KEY NOT NULL,
	`hash` text NOT NULL,
	`time` integer NOT NULL,
	`solar_system_id` integer NOT NULL,
	`victim_ship_type_id` integer,
	`total_value` real,
	`is_npc` integer DEFAULT false NOT NULL,
	`is_solo` integer DEFAULT false NOT NULL,
	`attacker_count` integer DEFAULT 0 NOT NULL,
	`war_id` integer,
	`aggregated` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE INDEX `killmails_time_idx` ON `killmails` (`time`);--> statement-breakpoint
CREATE INDEX `killmails_system_idx` ON `killmails` (`solar_system_id`,`time`);--> statement-breakpoint
CREATE INDEX `killmails_aggregated_idx` ON `killmails` (`aggregated`);--> statement-breakpoint
CREATE TABLE `sde_categories` (
	`id` integer PRIMARY KEY NOT NULL,
	`name` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `sde_constellations` (
	`id` integer PRIMARY KEY NOT NULL,
	`region_id` integer NOT NULL,
	`name` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `sde_factions` (
	`id` integer PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`corporation_id` integer
);
--> statement-breakpoint
CREATE TABLE `sde_groups` (
	`id` integer PRIMARY KEY NOT NULL,
	`category_id` integer NOT NULL,
	`name` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `sde_regions` (
	`id` integer PRIMARY KEY NOT NULL,
	`name` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `sde_systems` (
	`id` integer PRIMARY KEY NOT NULL,
	`constellation_id` integer NOT NULL,
	`region_id` integer NOT NULL,
	`name` text NOT NULL,
	`security` real NOT NULL
);
--> statement-breakpoint
CREATE INDEX `sde_systems_region_idx` ON `sde_systems` (`region_id`);--> statement-breakpoint
CREATE TABLE `sde_types` (
	`id` integer PRIMARY KEY NOT NULL,
	`group_id` integer NOT NULL,
	`name` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `sde_types_group_idx` ON `sde_types` (`group_id`);