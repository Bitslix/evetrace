import { createWriteStream, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import { type Db, findRepoRoot } from "@evetrace/db";
import yauzl from "yauzl";

const LATEST_URL = "https://developers.eveonline.com/static-data/eve-online-static-data-latest-jsonl.zip";

type Row = { _key: number; name?: { en?: string } } & Record<string, unknown>;

interface TableSpec {
  file: string;
  table: string;
  columns: string[];
  map: (r: Row) => unknown[] | null;
}

const en = (r: Row) => r.name?.en ?? `#${r._key}`;

/** Only the SDE tables evetrace needs (names for ships/systems/regions, groups for ship classes). */
const TABLES: TableSpec[] = [
  { file: "mapRegions.jsonl", table: "sde_regions", columns: ["id", "name"], map: (r) => [r._key, en(r)] },
  {
    file: "mapConstellations.jsonl",
    table: "sde_constellations",
    columns: ["id", "region_id", "name"],
    map: (r) => [r._key, r.regionID, en(r)],
  },
  {
    file: "mapSolarSystems.jsonl",
    table: "sde_systems",
    columns: ["id", "constellation_id", "region_id", "name", "security"],
    map: (r) => [r._key, r.constellationID, r.regionID, en(r), Number(r.securityStatus ?? 0)],
  },
  { file: "categories.jsonl", table: "sde_categories", columns: ["id", "name"], map: (r) => [r._key, en(r)] },
  {
    file: "groups.jsonl",
    table: "sde_groups",
    columns: ["id", "category_id", "name"],
    map: (r) => [r._key, r.categoryID, en(r)],
  },
  {
    file: "types.jsonl",
    table: "sde_types",
    columns: ["id", "group_id", "name"],
    map: (r) => [r._key, r.groupID, en(r)],
  },
  {
    file: "factions.jsonl",
    table: "sde_factions",
    columns: ["id", "name", "corporation_id"],
    map: (r) => [r._key, en(r), r.corporationID ?? null],
  },
];

/** Resolve the current SDE build number without downloading (redirect target carries it). */
export async function latestSdeBuild(userAgent: string): Promise<{ build: number; url: string }> {
  const res = await fetch(LATEST_URL, {
    method: "HEAD",
    redirect: "manual",
    headers: { "User-Agent": userAgent },
  });
  const build = Number(res.headers.get("x-sde-build-number"));
  const url = res.headers.get("location") ?? LATEST_URL;
  if (!build) throw new Error(`SDE: no build number (HTTP ${res.status})`);
  return { build, url };
}

export async function downloadSde(url: string, build: number, userAgent: string): Promise<string> {
  const dir = join(findRepoRoot(), "data", "sde");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `sde-${build}.zip`);
  if (existsSync(file)) return file;
  const res = await fetch(url, { headers: { "User-Agent": userAgent } });
  if (!res.ok || !res.body) throw new Error(`SDE download failed: HTTP ${res.status}`);
  const tmp = `${file}.part`;
  await pipeline(Readable.fromWeb(res.body as WebReadableStream), createWriteStream(tmp));
  const { renameSync } = await import("node:fs");
  renameSync(tmp, file);
  return file;
}

function openZip(file: string): Promise<yauzl.ZipFile> {
  return new Promise((resolve, reject) =>
    yauzl.open(file, { lazyEntries: true, autoClose: false }, (err, zip) =>
      err ? reject(err) : resolve(zip),
    ),
  );
}

/** Stream the wanted JSONL entries out of the zip and replace the sde_* tables. */
export async function importSdeZip(
  db: Db,
  file: string,
  log: (m: string) => void,
): Promise<Record<string, number>> {
  const wanted = new Map(TABLES.map((t) => [t.file, t]));
  const counts: Record<string, number> = {};
  const zip = await openZip(file);

  await new Promise<void>((resolve, reject) => {
    zip.on("error", reject);
    zip.on("end", () => resolve());
    zip.on("entry", (entry: yauzl.Entry) => {
      const spec = wanted.get(entry.fileName);
      if (!spec) return zip.readEntry();
      zip.openReadStream(entry, async (err, stream) => {
        if (err) return reject(err);
        try {
          const rows: unknown[][] = [];
          for await (const line of createInterface({ input: stream, crlfDelay: Infinity })) {
            if (!line.trim()) continue;
            const mapped = spec.map(JSON.parse(line) as Row);
            if (mapped) rows.push(mapped);
          }
          const placeholders = spec.columns.map(() => "?").join(", ");
          const insert = db.$client.prepare(
            `insert into ${spec.table} (${spec.columns.join(", ")}) values (${placeholders})`,
          );
          db.$client.transaction(() => {
            db.$client.prepare(`delete from ${spec.table}`).run();
            for (const r of rows) insert.run(...r);
          })();
          counts[spec.table] = rows.length;
          log(`[sde-import] ${spec.table}: ${rows.length}`);
          zip.readEntry();
        } catch (e) {
          reject(e);
        }
      });
    });
    zip.readEntry();
  });
  zip.close();
  return counts;
}

/** Read whole JSONL entries out of the SDE zip (for the few files that are processed, not copied). */
export async function readSdeJsonl<T>(file: string, names: string[]): Promise<Map<string, T[]>> {
  const out = new Map<string, T[]>();
  const zip = await openZip(file);
  await new Promise<void>((resolve, reject) => {
    zip.on("error", reject);
    zip.on("end", () => resolve());
    zip.on("entry", (entry: yauzl.Entry) => {
      if (!names.includes(entry.fileName)) return zip.readEntry();
      zip.openReadStream(entry, async (err, stream) => {
        if (err) return reject(err);
        try {
          const rows: T[] = [];
          for await (const line of createInterface({ input: stream, crlfDelay: Infinity }))
            if (line.trim()) rows.push(JSON.parse(line) as T);
          out.set(entry.fileName, rows);
          zip.readEntry();
        } catch (e) {
          reject(e);
        }
      });
    });
    zip.readEntry();
  });
  zip.close();
  return out;
}
