# EvETrace

Hintergrundprüfung von EVE-Online-Chars, Corps und Allianzen für Recruiter und Intel –
Historien, Timelines, Killmail-Aktivität, Netzwerk und Alt-Erkennung.

## Funktionen

- **Charakter:** Zeitstrahl (Corps → Allianzen → Ereignisse → Sec-Status → Killmail-Dichte, Zoom per Ziehen),
  Corp-Historie mit Kurzaufenthalten, Risiko-Badges, Aktivitäts-Heatmap (UTC) mit geschätzter Zeitzone,
  **mögliche Alts** mit erklärter Punktzahl, **Netzwerk** (Mitflieger, Gegner, Alt-Kandidaten), Änderungsprotokoll.
- **Corporation:** Member-Verlauf (rekonstruiert + offizielle Zählung), Member-Listen, **Flüsse** (Sankey: woher/wohin),
  Timeline mit erkannten Massenbewegungen, Aktivität, **Alt-Cluster** unter den aktuellen Membern.
- **Allianz:** Member-Corps, Beitritte/Austritte, Aktivität, Änderungen.
- **`/compare?ids=a,b,c,d`:** bis zu vier Chars nebeneinander – Signale je Paar, Corp-Historien auf einer Zeitachse,
  aktive Stunden, gemeinsame Corps und Killmails.
- Toplisten (`/corp`, `/alli`), Statistik (`/stats`), ⌘K-/`/`-Suche, Open-Graph-Vorschaubilder.

> Die Alt-Erkennung arbeitet nur mit öffentlichen Daten und liefert **Indizien, keine Beweise**.
> Jeder Treffer zeigt, welche Signale wie viele Punkte beigetragen haben.

## Aufbau

| Pfad                | Inhalt                                                                                       |
| ------------------- | -------------------------------------------------------------------------------------------- |
| `apps/web`          | Next.js 16 (App Router, Cache Components), Tailwind v4, shadcn/ui, recharts                  |
| `apps/worker`       | Eigenständiger Worker: SQLite-Job-Queue, Scheduler (croner), ESI-/zKill-Ingestion, CLI       |
| `packages/db`       | Drizzle-Schema + Migrationen, better-sqlite3 (WAL)                                           |
| `packages/esi`      | ESI-Client (Error-/Rate-Limit, 420/429, ETag)                                                |
| `packages/analysis` | Reine Analysefunktionen: History, Zeitzone, Massenbewegungen, Membership-Serien, Alt-Scoring |
| `packages/shared`   | Konstanten, ID-Bereiche, Bild-URLs                                                           |

Der Worker ist der einzige Prozess, der regelmäßig schreibt. Die Web-App liest und legt höchstens Jobs an
(„unbekannte ID nachladen“). Beide teilen sich eine SQLite-Datei im WAL-Modus.

## Start (Entwicklung)

```bash
pnpm install
cp .env.example .env      # USER_AGENT mit Kontakt setzen (ESI-Pflicht)
pnpm dev                  # web (http://localhost:3000) + worker; der Worker migriert beim Start
```

Wichtige Variablen in `.env`:

| Variable                                | Zweck                                                                     |
| --------------------------------------- | ------------------------------------------------------------------------- |
| `USER_AGENT`                            | Pflicht für ESI: App-Name + Kontakt                                       |
| `DATABASE_URL`                          | `file:./data/evetrace.db` (relativ zum Repo-Root) oder absoluter Pfad     |
| `SITE_URL`                              | Basis-URL für OG-Bilder; Produktion `https://evetrace.app`                |
| `SLOW_QUERY_MS`                         | Optional: Web loggt SQL-Statements ab dieser Dauer                        |
| `SQLITE_MMAP_MB`                        | Optional: Memory-Mapped I/O für SQLite in MB (Standard 1024, 0 = aus)     |
| `WAR_BACKFILL_MIN_ID`                   | Optional: älteste Kriegs-ID für den Backfill (Standard 600000 ≈ Mai 2018) |
| `WAR_SYNC_BUDGET` / `WAR_SYNC_DELAY_MS` | Optional: Kriege pro Lauf (900) und Pause je Anfrage (400 ms)             |
| `WORKER_CONCURRENCY`                    | Optional: Jobs gleichzeitig (Standard 8)                                  |
| `WORKER_RESERVED_SLOTS`                 | Optional: davon nur für Seitenaufrufe freigehalten (Standard 2)           |
| `ESI_MAX_INFLIGHT`                      | Optional: ESI-Anfragen gleichzeitig, über alle Jobs (Standard 20)         |

Externe Dienste werden gedrosselt, damit der Worker nirgends gesperrt wird: ESI über die
Rate-Limit- und Error-Limit-Header plus `ESI_MAX_INFLIGHT`, zKillboard R2Z2 mit 10 Anfragen/s
(Limit 15/s, sonst 1 h Sperre), die zKillboard-API mit 1 Anfrage pro 1,1 s und das Forum mit
1 Seite pro 1,5 s. Bei 429/420/503 (`Retry-After`) oder einer 403-Sperre von zKillboard fragt
der Worker den Dienst bis zum Ende der Pause nicht mehr an und legt die betroffenen Jobs zurück.

## Start mit Docker

```bash
cp .env.example .env      # USER_AGENT und SITE_URL setzen
docker compose up -d --build
docker compose exec -w /app worker pnpm worker seed --corp 98819796   # optional
```

Zwei Container aus einem `Dockerfile` (Targets `web` und `worker`), die Datenbank liegt im Volume `evetrace-data`
unter `/data/evetrace.db`. Die Web-App läuft als Next.js-Standalone-Server auf Port 3000 (`WEB_PORT` überschreibt ihn).

### Domains

Kanonisch ist **https://evetrace.app**. `evetrace.space`, `www.evetrace.space` und `www.evetrace.app` leitet die
Web-App selbst mit 308 dorthin um (`redirects()` in `apps/web/next.config.ts`); dafür müssen nur alle vier Hosts
per DNS auf denselben Server zeigen und der Reverse-Proxy sie an den Web-Container durchreichen. `.app` ist
HSTS-preloaded: Browser öffnen die Domain nur über HTTPS, ein TLS-Zertifikat (z. B. Let's Encrypt über Caddy) ist
also Pflicht.

## Dev-Daten (Seed)

ESI hat keine öffentlichen Mitgliederlisten – der Seed findet Mitglieder über die Killmails der Entity (zKillboard-API):

```bash
pnpm worker seed --corp 98819796 --pages 2 --max-members 150
pnpm worker seed --alliance 99010240 --depth 2
pnpm worker seed --character 90238227
pnpm worker run sde-import '{"force":true}'
```

## Worker-Jobs

| Job                                        | Takt                | Ersetzt (alt)                              | Aufgabe                                                                         |
| ------------------------------------------ | ------------------- | ------------------------------------------ | ------------------------------------------------------------------------------- |
| `killmail-feed`                            | 1 min (läuft ~50 s) | `poll_r2.js`                               | R2Z2 lesen, Killmails + Teilnehmer speichern, Aktivität/Mitflieger aggregieren  |
| `affiliation-sweep`                        | 20 s                | `update_characters_by_affiliation*.js`     | Corp-/Allianz-Wechsel + Biomass erkennen (Tier-basiert: 1 h … 7 d)              |
| `character-sweep`                          | 1 min               | `update_characters*.js`, `update_names.js` | Namen (bulk), Birthday, Sec-Status, Titel                                       |
| `history-sweep`                            | 1 min               | `update_characters_history.js`             | Corp-Historie für geänderte Chars                                               |
| `corporation-sweep`                        | 1 min               | `update_corporations.js`                   | Corp-Details + Allianz-Historie, Änderungsprotokoll                             |
| `alliance-sweep`                           | 1 min               | `update_alliances.js`                      | Allianz-Details + Mitglieds-Corps                                               |
| `recalc-aggregates`                        | 30 s                | `recalculate_*.js`                         | Getrackte Member, Ø-Sec, Aktivitätslevel                                        |
| `snapshot-daily`                           | täglich             | `daily.js`                                 | `member_snapshots`, Delta 7/30 Tage                                             |
| `build-toplists` / `build-stats`           | 2 h / 4 h           | `home.js`, `stats.js`                      | Toplisten + Statistik nach `kv_cache`                                           |
| `detect-corp-events`                       | 6 h                 | –                                          | Massenbewegungen (≥ 5 Member in 3 Tagen von/zur selben Corp)                    |
| `bazaar-sync`                              | 3 h                 | –                                          | Character Bazaar im offiziellen Forum: Verkaufsthreads → Char (nur Indiz)       |
| `recruitment-sync`                         | 3 h                 | –                                          | Recruitment-Boards im Forum: Anzeigen → Poster → Corp/Allianz (Recruitment-Tab) |
| `war-sync`                                 | 10 min              | –                                          | Kriege (Wardecs) aus ESI: neue, laufende, Backfill bis Mai 2018                 |
| `db-maintenance`                           | täglich             | –                                          | `PRAGMA optimize`, WAL-Checkpoint                                               |
| `sde-import`                               | täglich             | –                                          | EVE-SDE von Fenris Creations (nur bei neuem Build)                              |
| `discover-new-characters`                  | 15 s, nur Prod      | `populate_newbies.js`                      | Neue Char-IDs proben                                                            |
| `refresh-character/-corporation/-alliance` | on demand           | –                                          | Einzel-Refresh (Web, Seed)                                                      |

## Worker-CLI

```bash
pnpm worker jobs                      # bekannte Job-Typen
pnpm worker status                    # Queue-Statistik
pnpm worker run sync-alliance-list    # Job sofort ausführen
pnpm worker enqueue <type> '{"id":1}' # Job einreihen
```

## URLs und API

- Alte URLs bleiben gültig: `/character/<name>` und `/pilot/<name>` leiten per 308 auf die ID-URL um,
  `/list/corp/char/…` und `/list/alli/corp/…` auf die Entity-Seite. Unmögliche IDs liefern 404,
  IDs eines anderen Typs (`/character/<corp-id>`) leiten auf die richtige Seite um (`src/proxy.ts`).
- **API v1** (altes Format, CORS `*`): `/api/{character|corplist|allilist|corpdeparted|corpjoined}/<id>[/page/<n>]`,
  `/autocomplete/<query>`.
- **API v2:** `/api/v2/character/<id>/alts` (Kandidaten mit Signalen), `/api/v2/corporation/<id>/members`.

## Schema ändern

```bash
# packages/db/src/schema/*.ts anpassen, dann:
pnpm db:generate --name <beschreibung>
pnpm db:migrate        # der Worker migriert beim Start auch automatisch
```

## Qualität

```bash
pnpm typecheck && pnpm lint && pnpm test
pnpm --filter @evetrace/web e2e     # Playwright-Smoke-Tests gegen laufende Instanz mit Daten
```

Die Smoke-Tests nutzen den lokal installierten Chrome und suchen sich IDs aus den vorhandenen Daten.
Ohne Chrome: `pnpm --filter @evetrace/web exec playwright install chromium`, dann mit leerem `E2E_BROWSER_CHANNEL=` starten.
Gegen eine andere Instanz: `E2E_BASE_URL=https://… pnpm --filter @evetrace/web e2e`.
