CREATE TABLE `sde_omega_types` (
	`type_id` integer PRIMARY KEY NOT NULL,
	`skill_id` integer NOT NULL,
	`level` integer NOT NULL,
	`alpha_level` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `characters` ADD `omega_seen_at` integer;--> statement-breakpoint
ALTER TABLE `characters` ADD `omega_type_id` integer;--> statement-breakpoint
ALTER TABLE `characters` ADD `omega_killmail_id` integer;