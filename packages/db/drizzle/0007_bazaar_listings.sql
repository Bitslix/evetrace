CREATE TABLE `bazaar_listings` (
	`topic_id` integer PRIMARY KEY NOT NULL,
	`slug` text NOT NULL,
	`title` text NOT NULL,
	`author_name` text NOT NULL,
	`character_id` integer,
	`kind` text NOT NULL,
	`sold` integer DEFAULT false NOT NULL,
	`closed` integer DEFAULT false NOT NULL,
	`posts_count` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`last_posted_at` integer,
	`fetched_at` integer NOT NULL,
	`resolved_at` integer
);
--> statement-breakpoint
CREATE INDEX `bazaar_character_idx` ON `bazaar_listings` (`character_id`,`created_at`);