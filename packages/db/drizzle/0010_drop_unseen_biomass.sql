-- "Biomassed" changes for characters never seen alive: the first look at a freshly discovered id
-- already found it in Doomheim (old_value = no corp, or Doomheim itself). The deletion happened at
-- some unknown time before, not when it was logged, so it does not belong in the biomass list.
-- The worker no longer logs these (setBiomassed); this removes the ones logged before.
DELETE FROM `entity_changes`
WHERE `field` = 'biomassed' AND (`old_value` IS NULL OR `old_value` = '1000001');
