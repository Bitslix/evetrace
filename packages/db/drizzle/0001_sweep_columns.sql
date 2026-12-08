ALTER TABLE `alliances` ADD `delta_7d` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `alliances` ADD `delta_30d` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `characters` ADD `last_killmail_at` integer;--> statement-breakpoint
CREATE INDEX `characters_last_km_idx` ON `characters` (`last_killmail_at`);--> statement-breakpoint
ALTER TABLE `corporations` ADD `delta_7d` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `corporations` ADD `delta_30d` integer DEFAULT 0 NOT NULL;