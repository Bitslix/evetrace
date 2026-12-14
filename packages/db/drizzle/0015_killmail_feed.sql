CREATE TABLE `killmail_feed` (
	`seq` integer PRIMARY KEY NOT NULL,
	`received_at` integer NOT NULL,
	`package` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `killmail_feed_received_at_idx` ON `killmail_feed` (`received_at`);