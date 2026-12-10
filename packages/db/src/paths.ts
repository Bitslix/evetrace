import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Walk up from `start` until a directory containing pnpm-workspace.yaml is found. */
export function findRepoRoot(start = process.cwd()): string {
  let dir = resolve(/* turbopackIgnore: true */ start);
  for (;;) {
    if (existsSync(join(dir, "pnpm-workspace.yaml"))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return resolve(/* turbopackIgnore: true */ start);
    dir = parent;
  }
}

/** Minimal .env loader (repo root), so every app/package sees the same settings. */
export function loadRootEnv(name = ".env"): void {
  const file = join(findRepoRoot(), name);
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (!m?.[1] || process.env[m[1]] !== undefined) continue;
    process.env[m[1]] = (m[2] ?? "").replace(/^["']|["']$/g, "");
  }
}

/**
 * Resolve DATABASE_URL (`file:./data/evetrace.db`) to an absolute path.
 * Relative paths are relative to the repo root, not the cwd of the app.
 */
export function resolveDatabasePath(url = process.env.DATABASE_URL ?? "file:./data/evetrace.db"): string {
  const raw = url.replace(/^file:/, "");
  const path = isAbsolute(raw) ? raw : join(/* turbopackIgnore: true */ findRepoRoot(), raw);
  mkdirSync(dirname(path), { recursive: true });
  return path;
}

/** Lazily resolved so bundlers (Next/Turbopack) never evaluate import.meta.url for the web app. */
export function migrationsDir(): string {
  return join(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");
}
