#!/usr/bin/env bash
# Runs Lighthouse against a production image, with a throwaway PostgreSQL like
# scripts/docker-smoke-test.sh, so headers, compression and caching are what users get. Only the
# public pages (they need no sign-in). The URLs and thresholds are in lighthouserc.json; a URL
# that doesn't answer 200 yet (a page still being built) is skipped with a warning rather than
# failing the run. Needs Docker and Chrome (CHROME_PATH, or one chrome-launcher finds). Reports go
# to .lighthouseci/.
#   scripts/lighthouse.sh                          # builds tli:local first
#   scripts/lighthouse.sh ghcr.io/devinpearson/tm-tli-js:sha-abc1234
set -euo pipefail

IMAGE="${1:-}"
RUN_ID="tli-lighthouse-$$"
NET="$RUN_ID-net"
PG_IMAGE="postgres:16.15-alpine"
LHCI="@lhci/cli@0.16.0"
CONFIG="lighthouserc.json"

# The port the URLs in lighthouserc.json use.
PORT=$(bun -e "console.log(new URL(require('./$CONFIG').ci.collect.url[0]).port)")
base="http://127.0.0.1:$PORT"

if [ -z "$IMAGE" ]; then
  IMAGE=tli:local
  docker build -q -t "$IMAGE" . >/dev/null
fi

cleanup() {
  docker rm -fv "$RUN_ID-app" "$RUN_ID-db" >/dev/null 2>&1 || true
  docker network rm "$NET" >/dev/null 2>&1 || true
}
trap cleanup EXIT

docker network create "$NET" >/dev/null
docker run -d --name "$RUN_ID-db" --network "$NET" \
  -e POSTGRES_DB=tli -e POSTGRES_USER=tli -e POSTGRES_PASSWORD=lighthouse \
  "$PG_IMAGE" >/dev/null
for _ in $(seq 1 30); do
  docker exec "$RUN_ID-db" pg_isready -U tli -d tli >/dev/null 2>&1 && break
  sleep 1
done

# Same restrictions as deploy/compose.yml.
docker run -d --name "$RUN_ID-app" --network "$NET" -p "127.0.0.1:$PORT:3000" \
  --read-only --tmpfs /tmp --tmpfs /app/.next/cache:uid=1000,gid=1000 -v /app/uploads \
  -e POSTGRES_HOST="$RUN_ID-db" -e POSTGRES_DB=tli -e POSTGRES_USER=tli \
  -e POSTGRES_PASSWORD=lighthouse -e AUTH_SECRET=lighthouse-secret -e AUTH_URL="$base" \
  "$IMAGE" >/dev/null
for _ in $(seq 1 60); do
  curl -fsS "$base/api/health" >/dev/null 2>&1 && break
  sleep 1
done
if ! curl -fsS "$base/api/health" >/dev/null 2>&1; then
  echo "The app did not become healthy." >&2
  docker logs "$RUN_ID-app" 2>&1 | tail -40 >&2
  exit 1
fi

# Keep the URLs that exist; a page that isn't built yet (404) is skipped, not failed.
urls=()
while IFS= read -r url; do
  code=$(curl -s -o /dev/null -w '%{http_code}' "$url")
  if [ "$code" = "200" ]; then
    urls+=("--collect.url=$url")
  else
    echo "::warning::Lighthouse skips $url: it answered $code, not 200." >&2
  fi
done < <(bun -e "for (const url of require('./$CONFIG').ci.collect.url) console.log(url)")
if [ "${#urls[@]}" -eq 0 ]; then
  echo "None of the URLs in $CONFIG answered 200." >&2
  exit 1
fi

rm -rf .lighthouseci
bunx "$LHCI" autorun --config="$CONFIG" "${urls[@]}"
