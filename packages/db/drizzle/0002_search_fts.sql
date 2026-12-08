-- Full-text search over character / corporation / alliance names and tickers.
-- rowid = EVE id (ids are unique across entity types). Kept in sync by triggers.
-- SQLite-specific: the Postgres profile will use pg_trgm/tsvector instead.
CREATE VIRTUAL TABLE `search_index` USING fts5(
  name,
  ticker,
  kind UNINDEXED,
  tokenize = 'unicode61 remove_diacritics 2',
  prefix = '2 3 4'
);
--> statement-breakpoint
CREATE TRIGGER `characters_search_ai` AFTER INSERT ON `characters` WHEN new.name IS NOT NULL BEGIN
  INSERT INTO search_index(rowid, name, ticker, kind) VALUES (new.id, new.name, NULL, 'character');
END;
--> statement-breakpoint
CREATE TRIGGER `characters_search_au` AFTER UPDATE OF name ON `characters` BEGIN
  DELETE FROM search_index WHERE rowid = old.id;
  INSERT INTO search_index(rowid, name, ticker, kind) SELECT new.id, new.name, NULL, 'character' WHERE new.name IS NOT NULL;
END;
--> statement-breakpoint
CREATE TRIGGER `characters_search_ad` AFTER DELETE ON `characters` BEGIN
  DELETE FROM search_index WHERE rowid = old.id;
END;
--> statement-breakpoint
CREATE TRIGGER `corporations_search_ai` AFTER INSERT ON `corporations` WHEN new.name IS NOT NULL BEGIN
  INSERT INTO search_index(rowid, name, ticker, kind) VALUES (new.id, new.name, new.ticker, 'corporation');
END;
--> statement-breakpoint
CREATE TRIGGER `corporations_search_au` AFTER UPDATE OF name, ticker ON `corporations` BEGIN
  DELETE FROM search_index WHERE rowid = old.id;
  INSERT INTO search_index(rowid, name, ticker, kind) SELECT new.id, new.name, new.ticker, 'corporation' WHERE new.name IS NOT NULL;
END;
--> statement-breakpoint
CREATE TRIGGER `corporations_search_ad` AFTER DELETE ON `corporations` BEGIN
  DELETE FROM search_index WHERE rowid = old.id;
END;
--> statement-breakpoint
CREATE TRIGGER `alliances_search_ai` AFTER INSERT ON `alliances` WHEN new.name IS NOT NULL BEGIN
  INSERT INTO search_index(rowid, name, ticker, kind) VALUES (new.id, new.name, new.ticker, 'alliance');
END;
--> statement-breakpoint
CREATE TRIGGER `alliances_search_au` AFTER UPDATE OF name, ticker ON `alliances` BEGIN
  DELETE FROM search_index WHERE rowid = old.id;
  INSERT INTO search_index(rowid, name, ticker, kind) SELECT new.id, new.name, new.ticker, 'alliance' WHERE new.name IS NOT NULL;
END;
--> statement-breakpoint
CREATE TRIGGER `alliances_search_ad` AFTER DELETE ON `alliances` BEGIN
  DELETE FROM search_index WHERE rowid = old.id;
END;
--> statement-breakpoint
INSERT INTO search_index(rowid, name, ticker, kind) SELECT id, name, NULL, 'character' FROM characters WHERE name IS NOT NULL;
--> statement-breakpoint
INSERT INTO search_index(rowid, name, ticker, kind) SELECT id, name, ticker, 'corporation' FROM corporations WHERE name IS NOT NULL;
--> statement-breakpoint
INSERT INTO search_index(rowid, name, ticker, kind) SELECT id, name, ticker, 'alliance' FROM alliances WHERE name IS NOT NULL;
