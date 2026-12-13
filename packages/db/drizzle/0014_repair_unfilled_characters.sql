-- Characters found by discover-new-characters were fetched once, but only their ETag was kept, not
-- their details. The sweep's next fetch then got a 304 and marked them up to date: no birthday, sec
-- status, gender or race. The worker now stores what it fetched and refetches on a 304 with nothing
-- stored. This lets character-sweep fetch the ones left behind again, ahead of routine refreshes (300 a minute).
DELETE FROM `esi_etags`
WHERE `url` IN (
  SELECT 'https://esi.evetech.net/characters/' || `id` || '/' FROM `characters`
  WHERE `birthday` IS NULL AND `is_biomassed` = 0 AND `last_esi_update` IS NOT NULL
);
--> statement-breakpoint
UPDATE `characters` SET `last_esi_update` = NULL
WHERE `birthday` IS NULL AND `is_biomassed` = 0 AND `last_esi_update` IS NOT NULL;
