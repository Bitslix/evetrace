CREATE TABLE `character_skill_points` (
	`character_id` integer PRIMARY KEY NOT NULL,
	`total_sp` integer NOT NULL,
	`unallocated_sp` integer DEFAULT 0 NOT NULL,
	`fetched_at` integer NOT NULL,
	`verified_at` integer NOT NULL,
	`revoked_at` integer
);
--> statement-breakpoint
CREATE TABLE `character_sp_history` (
	`character_id` integer NOT NULL,
	`recorded_at` integer NOT NULL,
	`total_sp` integer NOT NULL,
	PRIMARY KEY(`character_id`, `recorded_at`)
);
--> statement-breakpoint
CREATE TABLE `character_sso` (
	`character_id` integer PRIMARY KEY NOT NULL,
	`owner_hash` text NOT NULL,
	`refresh_token_enc` text,
	`scopes` text NOT NULL,
	`linked_at` integer NOT NULL,
	`refreshed_at` integer,
	`revoked_at` integer,
	`last_error` text
);
