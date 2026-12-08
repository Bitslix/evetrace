CREATE TABLE `recruitment_ads` (
	`topic_id` integer PRIMARY KEY NOT NULL,
	`category_id` integer NOT NULL,
	`slug` text NOT NULL,
	`title` text NOT NULL,
	`author_name` text NOT NULL,
	`seeking` integer DEFAULT false NOT NULL,
	`closed` integer DEFAULT false NOT NULL,
	`posts_count` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`last_posted_at` integer,
	`fetched_at` integer NOT NULL,
	`character_id` integer,
	`corporation_id` integer,
	`alliance_id` integer,
	`resolved_at` integer
);
--> statement-breakpoint
CREATE INDEX `recruitment_ads_corp_idx` ON `recruitment_ads` (`corporation_id`,`last_posted_at`);--> statement-breakpoint
CREATE INDEX `recruitment_ads_alliance_idx` ON `recruitment_ads` (`alliance_id`,`last_posted_at`);--> statement-breakpoint
CREATE INDEX `recruitment_ads_posted_idx` ON `recruitment_ads` (`last_posted_at`);