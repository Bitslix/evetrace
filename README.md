<div align="center">

<img src="docs/images/logo.svg" alt="EVETrace logo" width="96" height="96" />

# EVETrace

**Who's behind that name?**<br />
Background checks for EVE Online: employment histories, timelines, killmail activity,
networks and possible alts for every capsuleer, corporation and alliance in New Eden.

[![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)](https://nextjs.org)
[![React](https://img.shields.io/badge/React-19-149eca?logo=react&logoColor=white)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178c6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06b6d4?logo=tailwindcss&logoColor=white)](https://tailwindcss.com)
[![SQLite](https://img.shields.io/badge/SQLite-WAL-003b57?logo=sqlite&logoColor=white)](https://sqlite.org)
<br />
[![Node.js](https://img.shields.io/badge/Node.js-22_LTS-5fa04e?logo=nodedotjs&logoColor=white)](https://nodejs.org)
[![pnpm](https://img.shields.io/badge/pnpm-10-f69220?logo=pnpm&logoColor=white)](https://pnpm.io)
[![Docker](https://img.shields.io/badge/Docker-compose-2496ed?logo=docker&logoColor=white)](#run-with-docker)
[![EVE Online](https://img.shields.io/badge/EVE_Online-fan_project-f04800)](https://www.eveonline.com)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

[Live site](https://evetrace.app) · [Features](#features) · [Self-hosting](#self-hosting) · [How the worker runs](#how-the-worker-runs) · [Development](#development)

<br />

<img src="docs/images/home.png" alt="EVETrace start page" width="100%" />

<table>
  <tr>
    <td width="50%"><img src="docs/images/character.png" alt="Character dossier with timeline" /></td>
    <td width="50%"><img src="docs/images/corporation.png" alt="Corporation dossier with membership chart" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Character dossier: corporations, alliances, wars and kills on one timeline</sub></td>
    <td align="center"><sub>Corporation dossier: members over time, joins and departures</sub></td>
  </tr>
</table>

</div>

---

## What it's for

EVETrace is a tracing tool. Put in a name and see where that pilot, corporation or alliance has been,
who they keep company with, and what their history says about them.

- **Tracing** – before you hand someone roles, hangar access or a seat in fleet, follow their full trail of
  corporations, alliances, names and security status.
- **Recruiters** – vet an applicant in minutes: do they hop corps every few weeks, leave when a war starts,
  arrive straight from a hostile group, or bring alts that always move together?
- **Recon & intel** – size up a corporation or alliance: when they are online, who they fly with, where members
  come from and go to, which wars they fight, and whether they are bleeding pilots.

It is inspired by Squizz Caphinator's [EVE Who](https://evewho.com) and keeps its paths: swap the domain in an
old EVE Who link (`/character/…`, `/pilot/…`, `/corporation/…`) and it lands on the same page.

## Features

- **Characters** – zoomable timeline (corporations → alliances → wars → events → security status → killmail
  density), corporation history with short stays marked, risk badges (corp hopper, war dodger, character sale),
  activity heatmap in EVE time with a time zone estimate, **possible alts** with an explained score,
  **network** (who they fly with and shoot at), **PewPew** (lifetime PvP record from zKillboard: level for
  recruiters, kills, losses and ranks, timezone / space / gang size, ship classes, every month, and the
  killmails of the last 12 months), **minimum skill points** estimated from the ships, weapons and fitted
  modules on their killmails and the ships zKillboard lists them flying (a lower bound), change log.
- **Corporations** – membership over time (reconstructed and official), member lists, **flows** (Sankey: where
  members came from and went to), detected mass movements, wars, **recruitment** (description, forum adverts and
  actual joins), alt clusters among current members, activity.
- **Alliances** – member corporations, joins and departures, activity, changes.
- **Compare** (`/compare?ids=a,b,c,d`) – up to four characters on one time axis with pair signals, shared
  corporations, shared killmails and active hours.
- Rankings (`/corp`, `/alli`), statistics (`/stats`), ⌘K / `/` search, Open Graph preview images,
  EVE Who–compatible URLs and API.

> [!NOTE]
> Alt detection only uses public data and gives **hints, not proof**. Every match shows which signals
> contributed how many points.

### Data sources

| Source                                                                           | Used for                                                           |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| [ESI](https://esi.evetech.net/ui/) (EVE Swagger Interface)                       | Characters, corporations, alliances, histories, affiliations, wars |
| [zKillboard](https://zkillboard.com) (R2Z2 feed and API)                         | Killmails, activity, co-pilots, discovering characters, PvP stats  |
| [EVE Online forums](https://forums.eveonline.com)                                | Character Bazaar sale threads, recruitment adverts                 |
| [SDE](https://developers.eveonline.com) (Static Data Export)                     | Ship types, groups, systems, regions, required skills              |
| [EVE Ref](https://docs.everef.net/datasets/reference-data) (reference data)      | Required skills of types the current SDE no longer has             |
| [EVE image server](https://developers.eveonline.com/docs/services/image-server/) | Portraits, logos and ship renders (loaded by the browser)          |

Every external service is throttled so the worker never gets rate-limited or banned
(see [Rate limits](#rate-limits)).

## Architecture

A pnpm + Turborepo monorepo in TypeScript:

| Path                | Contents                                                                                         |
| ------------------- | ------------------------------------------------------------------------------------------------ |
| `apps/web`          | Next.js 16 (App Router, Cache Components), Tailwind CSS v4, shadcn/ui, Recharts                  |
| `apps/worker`       | Standalone worker: SQLite job queue, scheduler (croner), ESI / zKillboard / forum ingestion, CLI |
| `packages/db`       | Drizzle schema and migrations, better-sqlite3 (WAL)                                              |
| `packages/esi`      | ESI client (error and rate limits, 420/429, ETag, per-group pauses)                              |
| `packages/analysis` | Pure analysis functions: histories, time zones, mass movements, wars, recruitment, alt scoring   |
| `packages/shared`   | Constants, ID ranges, image URLs                                                                 |

The **worker is the only process that writes** to the database. The web app reads and, at most, enqueues
jobs ("refresh this corporation", "load this unknown id"). Both share one SQLite file in WAL mode, so there is
no Redis, no message broker and no database server to run.

## Self-hosting

### Requirements

- **Docker** with Compose, _or_ **Node.js 22+** and **pnpm 10** (`corepack enable`)
- Disk space for the database: it starts small and grows steadily with the killmail feed, so leave a few GB free
  and keep an eye on it
- A contact for the `User-Agent` (an e-mail address or your EVE character name): ESI and zKillboard ask for one

### Configuration

Copy the example file and edit it:

```bash
cp .env.example .env
```

| Variable                        | Required | Default                   | Purpose                                                                |
| ------------------------------- | :------: | ------------------------- | ---------------------------------------------------------------------- |
| `USER_AGENT`                    |   yes    | –                         | Sent to every external service: app name, site and a contact           |
| `SITE_URL`                      |   yes    | `http://localhost:3000`   | Public base URL, used for canonical links and Open Graph images        |
| `DATABASE_URL`                  |          | `file:./data/evetrace.db` | SQLite file, relative to the repository root or absolute               |
| `NODE_ENV`                      |          | `development`             | `production` also turns on discovery of newly created characters       |
| `WORKER_CONCURRENCY`            |          | `8`                       | Jobs running at the same time                                          |
| `WORKER_RESERVED_SLOTS`         |          | `2`                       | Of those, slots kept free for refreshes triggered by page visits       |
| `WORKER_COMPUTE_THREADS`        |          | `3`                       | Threads for heavy reads (activity profiles, alt scoring); `0` = inline |
| `ESI_MAX_INFLIGHT`              |          | `20`                      | ESI requests in flight across all jobs                                 |
| `ESI_BASE_URL`                  |          | `https://esi.evetech.net` | ESI endpoint                                                           |
| `ESI_COMPATIBILITY_DATE`        |          | `2025-08-26`              | `X-Compatibility-Date` header sent to ESI                              |
| `WAR_BACKFILL_MIN_ID`           |          | `600000`                  | Oldest war id to backfill (≈ May 2018)                                 |
| `WAR_SYNC_BUDGET`               |          | `900`                     | Wars fetched per `war-sync` run                                        |
| `WAR_SYNC_DELAY_MS`             |          | `400`                     | Pause between war requests                                             |
| `SKILL_ESTIMATE_MAX_KILLMAILS`  |          | `1000`                    | Skill point floor: at most this many of a pilot's newest killmails     |
| `SQLITE_MMAP_MB`                |          | `1024`                    | Memory-mapped I/O for SQLite in MB (`0` = off)                         |
| `SLOW_QUERY_MS`                 |          | –                         | The web app logs SQL statements slower than this                       |
| `WEB_PORT`                      |          | `3000`                    | Docker Compose only: host port of the web container                    |
| `KILLMAIL_FEED_RETENTION_HOURS` |          | `48`                      | Hours the raw R2Z2 packages are kept for `/api/internal/killmails`     |
| `INTERNAL_API_TOKEN`            |          | –                         | Bearer token for `/api/internal/killmails`; empty = endpoint off (404) |
| `EVE_SSO_CLIENT_ID`             |          | –                         | EVE SSO application for "Verify me"; empty = off                       |
| `EVE_SSO_CLIENT_SECRET`         |          | –                         | Its secret: in `.env.worker`, read by the worker only                  |
| `SSO_TOKEN_KEY`                 |          | –                         | 32 bytes, base64: encrypts stored refresh tokens (`.env.worker`)       |

### "Verify me" (EVE SSO)

Pilots can link their character on its page ("LOG IN with EVE Online") so it shows their real skill
points instead of the estimate from killmails. EVETrace asks for one scope, `esi-skills.read_skills.v1`,
and reads nothing else.

1. Create an application at [developers.eveonline.com](https://developers.eveonline.com): scope
   `esi-skills.read_skills.v1`, callback `<SITE_URL>/auth/eve/callback`.
2. Put its client id into `.env` as `EVE_SSO_CLIENT_ID`.
3. Put the secret and a token key into `.env.worker` next to it, which only the worker container loads:

   ```bash
   printf 'EVE_SSO_CLIENT_SECRET=%s\nSSO_TOKEN_KEY=%s\n' '<secret>' "$(openssl rand -base64 32)" > .env.worker
   chmod 600 .env.worker
   ```

The web app only sends the pilot to EVE Online and queues the returned code; the worker trades it for
tokens, validates the access token (signature, issuer, audience, scope), stores the refresh token
encrypted and keeps the skill points current. Pilots revoke access on EVE Online's third-party applications
page; the last value then stays, marked as no longer verified. Losing `SSO_TOKEN_KEY` only breaks the
links: pilots log in again.

### Run with Docker

```bash
cp .env.example .env               # set USER_AGENT and SITE_URL
docker compose up -d --build
```

This builds two containers from one `Dockerfile` (targets `web` and `worker`). They share the named volume
`evetrace-data`, where the database lives at `/data/evetrace.db`. The worker applies pending migrations when it
starts; the web app runs as a Next.js standalone server on port 3000 (`WEB_PORT` changes the host port).

Load the static data once instead of waiting for the daily run, and optionally seed a first corporation:

```bash
docker compose exec -w /app worker pnpm worker run sde-import
docker compose exec -w /app worker pnpm worker seed --corp 98127387   # optional
```

To update, run `scripts/deploy.sh`. It pulls, builds the new images while the old containers keep serving,
replaces the worker, then starts the new web container next to the old one and retires the old one once the new
one answers, so visitors are not dropped. `ONLY=web scripts/deploy.sh` builds and swaps only the web container and
leaves the worker running, for changes that touch no migrations or shared packages; `ONLY=worker` does the reverse.
After a successful deploy it removes the images of earlier EVETrace builds and trims Docker's build cache to 4 GB
(`BUILD_CACHE=8gb` keeps more), so building on the server does not fill the disk; other projects' images stay.
The web swap needs a reverse proxy that reaches the web container through a shared Docker network instead of a
published port, for example a `docker-compose.override.yml` like this:

```yaml
services:
  web:
    ports: !reset []
    networks:
      default: {}
      proxy: { aliases: [evetrace-web] } # the proxy forwards to http://evetrace-web:3000
networks:
  proxy: { external: true, name: my-proxy-network }
```

With a published port the script falls back to a plain restart (`docker compose up -d --build` does the same).
Back up the volume (or stop the worker and copy `evetrace.db`) before larger upgrades.

### Run without Docker

```bash
pnpm install
cp .env.example .env               # set USER_AGENT, SITE_URL and NODE_ENV=production
pnpm --filter @evetrace/web build
pnpm worker run sde-import         # once: ship and map data

# two long-running processes, e.g. as systemd services or with pm2:
pnpm --filter @evetrace/worker start
pnpm --filter @evetrace/web start  # http://localhost:3000
```

### Behind a reverse proxy

Put any reverse proxy with TLS in front of port 3000, for example [Caddy](https://caddyserver.com):

```caddyfile
evetrace.example.com {
	reverse_proxy localhost:3000
}
```

Set `SITE_URL` to the public address. If you serve several domains, `redirects()` in
[`apps/web/next.config.ts`](apps/web/next.config.ts) shows how to send alias hosts to the canonical one with a
permanent redirect; put your own hosts there.

### How the database fills up

ESI has no public member lists, so EVETrace learns about characters as it goes:

- **Killmail feed** – every killmail from zKillboard's R2Z2 feed adds its participants, their corporations and
  alliances. This is the main source and starts right away.
- **Page visits** – opening a character, corporation or alliance that is unknown or stale queues a refresh; the
  page shows the queue position and fills in once the worker is done.
- **Sweeps** – known entities are re-checked on a schedule (affiliations every hour to every week, depending on
  how active a character is).
- **Discovery** – in production, newly created characters are found by probing ids above the highest known one.
- **Seed** – fill a slice of the universe on purpose; members are found through the entity's killmails:

```bash
pnpm worker seed --corp 98127387 --pages 2 --max-members 150
pnpm worker seed --alliance 99010240 --depth 2
pnpm worker seed --character 90238227
```

### Database and backups

SQLite is a deliberate choice: one file, no server, and fast enough for this workload. Writes are serialised
by design: the worker is the only regular writer and holds the write lock for milliseconds at a time (well
under a second even during the heavy periodic jobs), while the web app reads without waiting thanks to WAL
mode. A few rules keep it that way:

- **Run exactly one worker** per database. The web app may run as several instances; it only reads and queues
  jobs.
- **Keep the database on a local disk** (a Docker volume or a local path). Network file systems such as NFS or
  SMB do not support the shared memory that WAL mode needs and can corrupt the file.
- **Back up with the CLI**, not by copying the file while the worker runs:

```bash
pnpm worker backup backups/evetrace.db                                 # without Docker
docker compose exec -w /app worker pnpm worker backup /data/backup.db  # with Docker
docker compose cp worker:/data/backup.db ./evetrace-backup.db
```

The backup uses SQLite's online backup API, so the worker keeps running while it copies, and the command checks
the copy with `PRAGMA quick_check` before it reports success.

**Daily backups with Docker:** `scripts/backup-db.sh` lets the worker make that copy, compresses it with zstd
into `backups/evetrace-<date>.db.zst` and keeps only the newest two (`BACKUP_KEEP=3` keeps three). Every step
runs at the lowest CPU and I/O priority, and a failed run leaves the existing backups alone. It needs `zstd` on
the host and free space of about 1.3 times the database. Run it from cron, for example every night at 00:00 (the
server's time zone):

```bash
echo '0 0 * * * root /opt/evetrace/scripts/backup-db.sh >> /var/log/evetrace-backup.log 2>&1' \
  > /etc/cron.d/evetrace-backup
```

**Offsite backups:** `BACKUP_DIR` sends the backups somewhere other than `backups/`, for example to remote
storage mounted on the host (an SMB/CIFS share, a storage box, NFS). Only the compressed file goes there; the
uncompressed copy is still made next to the database, so the free space it needs stays on the local disk. The
database itself must stay local (see above). Skipping the run while the mount is missing keeps the script from
writing into the empty mount point:

```bash
echo '0 0 * * * root mountpoint -q /mnt/offsite && BACKUP_DIR=/mnt/offsite/evetrace /opt/evetrace/scripts/backup-db.sh >> /var/log/evetrace-backup.log 2>&1' \
  > /etc/cron.d/evetrace-backup
```

Restore from there the same way, with the path of the offsite file.

To restore:

```bash
docker compose stop web worker
zstd -d -f backups/evetrace-20261211-000000.db.zst -o data/evetrace.db
rm -f data/evetrace.db-wal data/evetrace.db-shm
chown 1000:1000 data/evetrace.db
docker compose start worker web
```

Without the script, put a plain backup in place of `evetrace.db` the same way.

### Make it your own

A few places name the public instance and the people running it. Change them for your own deployment:

| What                                  | Where                                                                 |
| ------------------------------------- | --------------------------------------------------------------------- |
| Operator line and in-game corporation | `OPERATOR` in `apps/web/src/components/site-footer.tsx`               |
| "Support us" dialog (ISK donations)   | `apps/web/src/components/support-us.tsx`                              |
| About page story and credits          | `apps/web/src/app/about/page.tsx`                                     |
| Canonical domain and alias redirects  | `apps/web/next.config.ts`, fallback in `apps/web/src/lib/site-url.ts` |
| Label on Open Graph images            | `apps/web/src/lib/og.tsx`                                             |
| EVE recruitment link (1M SP offer)    | `REFERRAL_URL` in `apps/web/src/lib/promo.ts` (empty = hidden)        |

Keep the CCP / Fenris Creations notice in the footer: the
[EVE developer license](https://developers.eveonline.com) asks for it.

## How the worker runs

All jobs come from one queue in SQLite. A runner loop claims them by priority, runs up to `WORKER_CONCURRENCY`
at once with a limit per job type, and keeps `WORKER_RESERVED_SLOTS` free for refreshes triggered by visitors,
so a page visit never waits behind long background jobs.

```mermaid
flowchart TB
  subgraph IN["Who enqueues jobs"]
    direction LR
    WEB["Web app<br/>page visit → priority 5"]
    CRON["Scheduler<br/>cron schedules → priority 80"]
    SELF["Jobs themselves<br/>e.g. affiliation → priority 90"]
  end
  Q[("jobs table in SQLite<br/>ordered by priority, then time")]
  WEB --> Q
  CRON --> Q
  SELF --> Q
  Q --> LOOP{"Runner loop<br/>polls every 0.05–0.5 s<br/>8 jobs at once, 2 kept for visitors"}
  subgraph OD["On demand · served first"]
    direction TB
    RC["refresh-character ×10"]
    RCO["refresh-corporation ×5"]
    RA["refresh-alliance ×3"]
    KB["killmail-backfill ×1"]
    ZS["zkill-stats ×1"]
  end
  subgraph SW["ESI sweeps · ×1 each"]
    direction TB
    ST["esi-status · 1 min"]
    AF["affiliation · 20 s"]
    CS["character / history · 1 min"]
    COS["corporation / alliance · 1 min"]
  end
  subgraph FD["Feeds · ×1 each"]
    direction TB
    KF["killmail-feed · 1 min"]
    WS["war-sync · 10 min"]
    BZ["bazaar-sync · 3 h"]
    RS["recruitment-sync · 3 h"]
  end
  subgraph DV["Derived · database only"]
    direction TB
    RG["recalc · 30 s"]
    TL["toplists / stats · 2–4 h"]
    EV["corp-events · 6 h"]
    DL["snapshot / SDE / maintenance · daily"]
  end
  LOOP --> OD
  LOOP --> SW
  LOOP --> FD
  LOOP --> DV
  ESI[["ESI · one shared client<br/>rate-limit groups, error limit, max in flight"]]
  ZK[["zKillboard<br/>R2Z2 feed + API · paced per host"]]
  FO[["EVE Online forums<br/>Character Bazaar + recruitment · paced per host"]]
  OD --> ESI
  SW --> ESI
  WS --> ESI
  RS --> ESI
  KF --> ZK
  KB --> ZK
  ZS --> ZK
  BZ --> FO
  RS --> FO
  classDef src fill:#e1f5ee,stroke:#0f6e56,color:#04342c;
  classDef q fill:#faeeda,stroke:#854f0b,color:#412402;
  class ESI,ZK,FO src;
  class Q,LOOP q;
```

What happens when someone opens a page the database does not know well yet:

```mermaid
sequenceDiagram
  autonumber
  actor V as Visitor
  participant W as Web app
  participant Q as jobs table
  participant R as Worker loop
  participant E as ESI
  participant Z as zKillboard
  V->>W: opens /corporation/123
  W->>Q: refresh-corporation:123 (priority 5)
  W->>Q: killmail-backfill (priority 6, at most once a day)
  W->>Q: zkill-stats (characters, priority 7, at most once a day)
  W-->>V: page + "queue position 3 · about 10 s"
  loop every 3–30 s while waiting
    V->>W: router.refresh()
    W->>Q: read position + worker heartbeat
    W-->>V: new position / ETA
  end
  R->>Q: claim (free slot, by priority)
  activate R
  R->>E: GET /corporations/123 (ETag)
  R->>E: GET /corporations/123/alliancehistory
  R->>Q: job done → row deleted
  deactivate R
  R->>Z: backfill: latest ~200 kills (paced)
  V->>W: router.refresh()
  W-->>V: full data, the hint disappears
  Note over R,E: war-sync, bazaar-sync, recruitment-sync, killmail-feed and the sweeps<br/>run on their own schedules. A page visit does not start them.
```

Identical requests collapse into one job (`dedupe_key`) and the queue is capped, so a thousand visitors opening
the same page still cause a single refresh.

### Jobs

| Job                                        | Schedule           | Task                                                                                                  |
| ------------------------------------------ | ------------------ | ----------------------------------------------------------------------------------------------------- |
| `killmail-feed`                            | 1 min (runs ~50 s) | Read R2Z2, store killmails and participants, aggregate activity and co-pilots; keep the raw packages  |
| `affiliation-sweep`                        | 20 s               | Detect corporation / alliance changes and biomassing (tiered: 1 h … 7 d)                              |
| `character-sweep`                          | 1 min              | Names (bulk), birthday, security status, title                                                        |
| `history-sweep`                            | 1 min              | Corporation history of characters that changed                                                        |
| `corporation-sweep`                        | 1 min              | Corporation details, alliance history, change log                                                     |
| `alliance-sweep`                           | 1 min              | Alliance details and member corporations                                                              |
| `sync-alliance-list`                       | hourly             | All alliances from ESI                                                                                |
| `recalc-aggregates`                        | 30 s               | Tracked members, average security status, activity level                                              |
| `snapshot-daily`                           | daily              | `member_snapshots`, 7- and 30-day deltas                                                              |
| `build-toplists` / `build-stats`           | 2 h / 4 h          | Rankings and statistics into `kv_cache`                                                               |
| `detect-corp-events`                       | 6 h                | Mass movements (≥ 5 members within 3 days from / to the same corporation)                             |
| `war-sync`                                 | 10 min             | Wars from ESI: new, running, backfill to May 2018                                                     |
| `bazaar-sync`                              | 3 h                | Character Bazaar sale threads on the forums → character (a hint only)                                 |
| `recruitment-sync`                         | 3 h                | Recruitment boards on the forums (last six months) → poster → corp / alliance                         |
| `sde-import`                               | daily              | Static Data Export, only when a new build is out                                                      |
| `db-maintenance`                           | daily              | `PRAGMA optimize`, WAL checkpoint                                                                     |
| `discover-new-characters`                  | 15 s, production   | Probe for newly created character ids; keeps the probed character's details                           |
| `integrity-sweep`                          | 6 h                | Hands entities marked fetched but empty back to the sweeps; logs what they left for over 1 h          |
| `refresh-character/-corporation/-alliance` | on demand          | Single refresh (page visit, seed)                                                                     |
| `lookup-name`                              | on demand          | Exact name → id on ESI when the search finds nobody ("Look up in EVE"); stores a found pilot at once  |
| `killmail-backfill`                        | on demand          | Recent killmails of one entity from the zKillboard API; names the pilots and corps it brings in       |
| `zkill-stats`                              | on demand          | Lifetime PvP statistics of one character from the zKillboard API (PewPew tab)                         |
| `skill-estimate`                           | on demand          | Skill point floor of one character from its killmails and zKillboard's ship list (needs `sde-import`) |
| `eve-event`                                | 30 min             | In-game event running now, from EVE Online's news feed (home page artwork)                            |
| `sso-verify`                               | on demand          | "Verify me": trade the EVE SSO code for tokens, check the token, read the pilot's skill points        |
| `verified-skills`                          | on demand          | Skill points of a linked pilot again (page visit after 6 h); drops the link when access is revoked    |
| `verified-skills-sweep`                    | daily              | Queue `verified-skills` for every link not read for a day; drop old login outcomes                    |

### Rate limits

EVETrace is a guest on other people's servers and paces itself accordingly:

- **ESI** – follows the rate-limit groups (`X-Ratelimit-*`) and the error limit, pauses only the affected group
  on 429 and everything on 420, uses ETags so unchanged data costs nothing, caps requests in flight
  (`ESI_MAX_INFLIGHT`) and detects downtime through `/status`.
- **zKillboard** – the R2Z2 feed at 10 requests/s (the limit is 15/s, with a one-hour ban above it), the API at
  one request per 1.1 s, gzip and a `User-Agent` on every request.
- **Forums** – one page every 1.5 s, shared by both forum jobs.
- **EVE Ref** – one request per second, only for types missing from the SDE; every answer is cached for good.
- On 429, 420 or 503 a host is left alone until `Retry-After` has passed (for an hour after a zKillboard 403).
  zKillboard pauses grow while it keeps refusing: 2 minutes, then 4, 8, 16, up to 30 minutes.
  Jobs that hit a paused host go back into the queue without using up an attempt.
- R2Z2's `sequence.json` is only read to find the starting point, and when the next sequence stayed missing ten
  times in a row (a gap, or a quiet feed); a caught-up feed waits 6 s and asks for the next number again.

### Worker CLI

```bash
pnpm worker jobs                       # list job types
pnpm worker status                     # queue statistics
pnpm worker run <type> ['{"key":1}']   # run a job right now
pnpm worker enqueue <type> '{"id":1}'  # queue a job
pnpm worker seed --corp <id> | --alliance <id> | --character <id> [--depth 1|2] [--pages 2] [--max-members 500]
pnpm worker backup <file>              # consistent copy of the database, safe while running
```

## URLs and API

- **EVE Who–compatible URLs**: `/character/<name>` and `/pilot/<name>` redirect (308) to the id URL;
  `/list/corp/char/…` and `/list/alli/corp/…` go to the entity page. Impossible ids return 404; an id of another
  kind (`/character/<corp-id>`) redirects to the right page.
- **API v1** (EVE Who format, CORS `*`):
  `/api/{character|corplist|allilist|corpdeparted|corpjoined}/<id>[/page/<n>]`, `/autocomplete/<query>`.
- **Internal**: `/api/internal/killmails?after=<seq>&limit=<n>` hands the raw R2Z2 packages the worker read
  (kept for `KILLMAIL_FEED_RETENTION_HOURS`) to services on the same IP, so only one of them polls zKillboard.
  Requires `Authorization: Bearer <INTERNAL_API_TOKEN>` (404 when the token is not configured, 401 when it does
  not match). `after` defaults to 0, `limit` to 500 (max 1000). Answer:
  `{"packages": [...], "next": <seq of the last package, or after>, "head": <newest seq kept>, "oldest": <oldest seq kept>}`;
  ask again with `after=next`. Never cached.
- **API v2**: `/api/v2/character/<id>/alts` (candidates with signals; scored by the worker, so a first request may answer `202` with `"status": "pending"` and empty lists: ask again a few seconds later), `/api/v2/corporation/<id>/members`.

## Development

```bash
pnpm install
cp .env.example .env      # set USER_AGENT
pnpm dev                  # web on http://localhost:3000 + worker (migrates on start)
pnpm worker run sde-import
pnpm worker seed --corp 98127387 --pages 2 --max-members 150
```

With `NODE_ENV=development` the character discovery job stays off.

### Changing the schema

```bash
# edit packages/db/src/schema/*.ts, then:
pnpm db:generate --name <description>
pnpm db:migrate        # the worker also migrates on start
```

### Checks

```bash
pnpm typecheck && pnpm lint && pnpm test
pnpm --filter @evetrace/web e2e     # Playwright smoke tests against a running instance with data
```

The smoke tests use your local Chrome and pick ids from the existing data. Without Chrome, run
`pnpm --filter @evetrace/web exec playwright install chromium` and start them with an empty
`E2E_BROWSER_CHANNEL=`. To test another instance: `E2E_BASE_URL=https://… pnpm --filter @evetrace/web e2e`.

## Contributing

Forks, self-hosted instances and contributions are all welcome.

- **Features and fixes** – open an issue to talk an idea through, or send a pull request. New analysis, data
  sources and better heuristics are especially welcome.
- **Design is fixed** – the look, theme and page structure of EVETrace stay as they are. Pull requests add to
  the site within that design rather than redesigning it. Your own fork is, of course, yours to change.
- Before opening a pull request, run `pnpm typecheck && pnpm lint && pnpm test`.

## Credits

- Squizz Caphinator for EVE Who and [zKillboard](https://zkillboard.com), which set the standard for this kind of
  tool and still provide the killmails EVETrace learns from.
- CCP Games / Fenris Creations for ESI, the SDE, the image server and the forums.
- Run by [Bitslix](https://bitslix.com), in game Bitslix Inc. Ideas, bugs or a pilot that looks wrong?
  Open an issue or send an EVE mail to the corporation.

## License

The code is released under the [MIT License](LICENSE). EVE Online data, names, images and logos remain the
property of CCP hf. and are used under the EVE developer license; they are not covered by the MIT License.

---

<sub>
© CCP hf., operating as Fenris Creations. All rights reserved. "EVE", "EVE Online", "CCP", "Fenris Creations" and
all related logos and images are trademarks or registered trademarks of CCP hf. EVETrace is a fan project and
not affiliated with or endorsed by Fenris Creations.
</sub>
