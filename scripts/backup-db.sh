#!/usr/bin/env bash
# Daily backup of the SQLite database on a Docker Compose install, for cron:
#   1. the worker copies the live database with SQLite's online backup API (it keeps running) and
#      checks the copy with PRAGMA quick_check; the live file is only read
#   2. the copy is compressed with zstd into backups/, under a dated name
#   3. only the newest BACKUP_KEEP backups stay (default 2)
#
# Every step runs at the lowest CPU and I/O priority, so visitors and the worker come first.
# A run that fails leaves the existing backups as they are; partial files never count as backups.
#
#   scripts/backup-db.sh                    # from anywhere; paths are relative to the checkout
#   BACKUP_KEEP=3 scripts/backup-db.sh      # keep three instead of two
#   BACKUP_DIR=/mnt/offsite/evetrace scripts/backup-db.sh   # write the backups somewhere else
#
# Offsite: point BACKUP_DIR at mounted remote storage (an SMB/CIFS share, a storage box, NFS).
# Only the compressed backup goes there; the uncompressed copy stays next to the database on the
# local disk. Keep the live database itself on the local disk: SQLite's WAL mode does not work on
# network file systems.
#
# Cron (as root, see README "Database and backups"):
#   0 0 * * * root /opt/evetrace/scripts/backup-db.sh >> /var/log/evetrace-backup.log 2>&1
#
# Restore: stop web and worker, unpack a backup over data/evetrace.db, delete evetrace.db-wal and
# evetrace.db-shm next to it, start again. Step by step in the README.
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT=$(pwd)

KEEP=${BACKUP_KEEP:-2}
DATA_DIR=${BACKUP_DATA_DIR:-$ROOT/data}           # host side of the worker's /data
BACKUP_DIR=${BACKUP_DIR:-$ROOT/backups}
DB_FILE=$DATA_DIR/evetrace.db
TMP_DIR=$DATA_DIR/.backup-tmp                     # inside /data, so the worker can write there
STAMP=$(date -u +%Y%m%d-%H%M%S)
NAME=evetrace-$STAMP.db

log() { printf '%s [backup] %s\n' "$(date -u '+%Y-%m-%d %H:%M:%S')" "$*"; }
fail() { log "FAILED: $*"; exit 1; }
low() { nice -n 19 ionice -c3 "$@"; }

case "$KEEP" in '' | *[!0-9]* | 0) fail "BACKUP_KEEP must be a number of at least 1, not '$KEEP'" ;; esac

# One run at a time: a slow run must not overlap the next.
exec 9>/run/lock/evetrace-backup.lock
flock -n 9 || fail "another backup is still running"

[ -f "$DB_FILE" ] || fail "no database at $DB_FILE"
WORKER=$(docker compose ps -q worker 2>/dev/null || true)
[ -n "$WORKER" ] || fail "the worker container is not running"

# Room for the uncompressed copy plus the compressed one, with a margin.
need=$(($(stat -c %s "$DB_FILE") * 13 / 10 / 1024))
free=$(df -Pk "$DATA_DIR" | awk 'NR == 2 { print $4 }')
[ "$free" -gt "$need" ] || fail "only $((free / 1048576)) GB free, need about $((need / 1048576)) GB"

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"
# Leftovers of an interrupted run.
rm -rf "$TMP_DIR"
rm -f "$BACKUP_DIR"/*.part
mkdir -p "$TMP_DIR"
chown "$(stat -c %u:%g "$DATA_DIR")" "$TMP_DIR"
trap 'rm -rf "$TMP_DIR"; rm -f "$BACKUP_DIR/$NAME.zst.part"' EXIT

log "copying $(du -h "$DB_FILE" | cut -f1) database"
if ! docker exec "$WORKER" nice -n 19 ionice -c3 node_modules/.bin/tsx src/cli.ts backup "/data/.backup-tmp/$NAME" 2>&1 |
  while IFS= read -r line; do log "$line"; done; then
  fail "the worker could not copy or check the database"
fi
[ -s "$TMP_DIR/$NAME" ] || fail "the copy is missing"

log "compressing"
low zstd -q -T2 -6 "$TMP_DIR/$NAME" -o "$BACKUP_DIR/$NAME.zst.part"
low zstd -q -t "$BACKUP_DIR/$NAME.zst.part" || fail "the compressed backup does not unpack"
mv "$BACKUP_DIR/$NAME.zst.part" "$BACKUP_DIR/$NAME.zst"
chmod 600 "$BACKUP_DIR/$NAME.zst"
log "wrote $BACKUP_DIR/$NAME.zst ($(du -h "$BACKUP_DIR/$NAME.zst" | cut -f1))"

# Keep the newest $KEEP, delete the rest.
ls -1t "$BACKUP_DIR"/evetrace-*.db.zst 2>/dev/null | tail -n +$((KEEP + 1)) | while IFS= read -r old; do
  rm -f -- "$old"
  log "removed $(basename "$old")"
done
log "done; $(ls -1 "$BACKUP_DIR"/evetrace-*.db.zst | wc -l) backup(s) kept, $(du -sh "$BACKUP_DIR" | cut -f1) in all"
