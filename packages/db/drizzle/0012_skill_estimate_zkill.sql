ALTER TABLE `character_skill_estimates` ADD `zkill_ship_types` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Cached zKillboard stats predate the ship list the estimate now reads: let the next visit fetch them
-- again, which also makes the pilot's estimate stale and recomputed with the ship list.
UPDATE `kv_cache` SET `updated_at` = 0 WHERE `key` LIKE 'zkill-stats:character:%';
