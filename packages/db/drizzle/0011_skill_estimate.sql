CREATE TABLE `character_skill_estimates` (
	`character_id` integer PRIMARY KEY NOT NULL,
	`min_sp` integer NOT NULL,
	`skill_count` integer NOT NULL,
	`killmails_used` integer NOT NULL,
	`oldest_killmail_at` integer,
	`newest_killmail_at` integer,
	`top_type_id` integer,
	`unknown_types` integer DEFAULT 0 NOT NULL,
	`sde_build` integer,
	`computed_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `sde_skill_ranks` (
	`skill_id` integer PRIMARY KEY NOT NULL,
	`rank` real NOT NULL
);
--> statement-breakpoint
CREATE TABLE `sde_type_skills` (
	`type_id` integer NOT NULL,
	`skill_id` integer NOT NULL,
	`level` integer NOT NULL,
	PRIMARY KEY(`type_id`, `skill_id`)
);
--> statement-breakpoint
ALTER TABLE `killmails` ADD `victim_fit` text;