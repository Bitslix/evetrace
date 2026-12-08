CREATE TABLE `war_sides` (
	`war_id` integer NOT NULL,
	`entity_id` integer NOT NULL,
	`entity_type` text NOT NULL,
	`side` text NOT NULL,
	PRIMARY KEY(`war_id`, `entity_id`)
);
--> statement-breakpoint
CREATE INDEX `war_sides_entity_idx` ON `war_sides` (`entity_id`,`war_id`);--> statement-breakpoint
CREATE TABLE `wars` (
	`id` integer PRIMARY KEY NOT NULL,
	`declared` integer NOT NULL,
	`started` integer,
	`finished` integer,
	`retracted` integer,
	`mutual` integer DEFAULT false NOT NULL,
	`open_for_allies` integer DEFAULT false NOT NULL,
	`aggressor_isk` real DEFAULT 0 NOT NULL,
	`aggressor_ships` integer DEFAULT 0 NOT NULL,
	`defender_isk` real DEFAULT 0 NOT NULL,
	`defender_ships` integer DEFAULT 0 NOT NULL,
	`fetched_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `wars_finished_idx` ON `wars` (`finished`);