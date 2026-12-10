#!/usr/bin/env bash
# Update a Docker Compose install without dropping visitors:
#   1. pull and build the new images while the old containers keep serving
#   2. replace the worker (it applies migrations on start and serves no visitors)
#   3. start a second web container next to the old one, wait until it answers and warm its
#      prerendered pages, then retire the old one
#
# Step 3 needs the web container to be reached through a network name (a reverse proxy on a
# shared Docker network), not a published host port: two containers cannot bind the same port.
# With a published port the script falls back to a plain restart (a few seconds of downtime).
#
#   scripts/deploy.sh              # from the repository root on the server
#   SKIP_PULL=1 scripts/deploy.sh  # deploy the checkout as it is
#   ONLY=web scripts/deploy.sh     # build and swap only the web container (front-end changes)
#   ONLY=worker scripts/deploy.sh  # build and replace only the worker
#
# ONLY=web leaves the running worker as it is, so it must not be used when the change touches
# migrations or code the worker shares (packages/*): the worker applies migrations on start.
#
# After a successful deploy the images of earlier EVETrace builds are removed and Docker's build
# cache is trimmed to BUILD_CACHE (default 4gb), so builds on the server do not fill the disk.
# Other projects' images on the same host are left alone. A failed deploy cleans up nothing.
set -euo pipefail
cd "$(dirname "$0")/.."

ONLY=${ONLY:-}
case "$ONLY" in
  "" | web | worker) ;;
  *) echo "ONLY must be web or worker, not '$ONLY'" >&2; exit 2 ;;
esac

# Prerendered pages that are worth refreshing before visitors see them.
WARM_PATHS=(/ /corp /alli /stats /about)

log() { printf '%s [deploy] %s\n' "$(date -u +%H:%M:%S)" "$*"; }

# Images of earlier builds (untagged once a newer build took the tag) that no container uses, and
# the build cache beyond BUILD_CACHE. Only images of this Compose project are touched.
cleanup() {
  local project
  project=$(docker compose config 2>/dev/null | sed -n 's/^name: //p' | head -n1)
  [ -n "$project" ] && docker image prune -f --filter dangling=true \
    --filter "label=com.docker.compose.project=$project" >/dev/null || true
  docker builder prune -f --max-used-space "${BUILD_CACHE:-4gb}" >/dev/null || true
  log "old images removed, build cache trimmed; $(df -h --output=avail . | tail -1 | tr -d ' ') free"
}

# Ask a web container for a path; exits 0 on a 2xx answer.
fetch() {
  docker exec "$1" node -e \
    "fetch('http://127.0.0.1:3000$2').then(r=>r.text().then(()=>process.exit(r.ok?0:1))).catch(()=>process.exit(1))"
}

if [ -z "${SKIP_PULL:-}" ]; then
  log "pulling"
  git pull --ff-only
fi

if [ -n "$ONLY" ]; then
  log "building the $ONLY image only (the running containers keep serving)"
  docker compose build "$ONLY"
else
  log "building images (the running containers keep serving)"
  docker compose build
fi

if [ "$ONLY" != web ]; then
  log "replacing the worker"
  docker compose up -d --no-deps worker
fi
if [ "$ONLY" = worker ]; then
  cleanup
  log "done (web left as it is)"
  exit 0
fi

old=$(docker compose ps -q web)
# Prints host:port when published; ":0" (still exit 0) when it is not.
published=$(docker compose port web 3000 2>/dev/null || true)
if [ -z "$old" ] || [[ "$published" =~ :[1-9] ]]; then
  log "web: plain restart (no running container, or a published host port)"
  docker compose up -d --no-deps web
  cleanup
  exit 0
fi

log "starting a new web container next to the old one"
docker compose up -d --no-deps --no-recreate --scale web=2 web
new=$(docker compose ps -q web | grep -v -x -F "$old" | head -n1)
[ -n "$new" ] || { log "no new web container appeared"; exit 1; }

for i in $(seq 1 60); do
  fetch "$new" /about && break
  [ "$i" -eq 60 ] && { log "new web container did not answer; keeping the old one"; docker rm -f "$new" >/dev/null; exit 1; }
  sleep 1
done
log "new web container is up"

# Pages prerendered at build time carry an empty database's data. The first request after a
# deploy serves that copy and refreshes it in the background, so make those first requests here.
for _ in 1 2; do
  for p in "${WARM_PATHS[@]}"; do fetch "$new" "$p" || true; done
  sleep 2
done
log "pages warmed"

log "retiring the old web container"
docker stop -t 15 "$old" >/dev/null
docker rm "$old" >/dev/null
cleanup
log "done"
