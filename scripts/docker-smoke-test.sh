#!/usr/bin/env bash
# Runs a freshly built image against a throwaway PostgreSQL before it is pushed:
#   scripts/docker-smoke-test.sh ghcr.io/devinpearson/tm-tli-js:sha-abc1234
set -euo pipefail

IMAGE="${1:?usage: docker-smoke-test.sh <image>}"
RUN_ID="tli-smoke-$$"
NET="$RUN_ID-net"
PORT="${SMOKE_PORT:-18095}"
PG_IMAGE="postgres:16.15-alpine"
base="http://127.0.0.1:$PORT"

cleanup() {
  # -v also removes the app's anonymous uploads volume.
  docker rm -fv "$RUN_ID-app" "$RUN_ID-db" "$RUN_ID-nodb" >/dev/null 2>&1 || true
  docker network rm "$NET" >/dev/null 2>&1 || true
}
trap cleanup EXIT
fail() {
  echo "SMOKE TEST FAILED: $*" >&2
  docker logs "$RUN_ID-app" 2>&1 | tail -40 >&2 || true
  exit 1
}

docker network create "$NET" >/dev/null

echo "1. Refuses to start without a database"
if docker run --name "$RUN_ID-nodb" --network "$NET" -e AUTH_SECRET=x -e POSTGRES_HOST=nowhere \
  -e POSTGRES_PASSWORD=x "$IMAGE" >/dev/null 2>&1; then
  fail "the app started without a database"
fi

echo "2. Migrates an empty database and reports healthy"
docker run -d --name "$RUN_ID-db" --network "$NET" \
  -e POSTGRES_DB=tli -e POSTGRES_USER=tli -e POSTGRES_PASSWORD=smoke \
  "$PG_IMAGE" >/dev/null
for _ in $(seq 1 30); do
  docker exec "$RUN_ID-db" pg_isready -U tli -d tli >/dev/null 2>&1 && break
  sleep 1
done

# Same restrictions as deploy/compose.yml, with a fresh volume for uploads like its `uploads`.
docker run -d --name "$RUN_ID-app" --network "$NET" -p "127.0.0.1:$PORT:3000" \
  --read-only --tmpfs /tmp --tmpfs /app/.next/cache:uid=1000,gid=1000 -v /app/uploads \
  -e POSTGRES_HOST="$RUN_ID-db" -e POSTGRES_DB=tli -e POSTGRES_USER=tli \
  -e POSTGRES_PASSWORD=smoke -e AUTH_SECRET=smoke-secret -e AUTH_URL="$base" \
  "$IMAGE" >/dev/null

for _ in $(seq 1 60); do
  curl -fsS "$base/api/health" >/dev/null 2>&1 && break
  sleep 1
done
# Capture responses before grepping: with pipefail, `curl | grep -q` fails when grep stops reading
# early on a large body, which looks like a missing page.
health=$(curl -fsS "$base/api/health")
grep -q '"ok"' <<<"$health" || fail "/api/health is not ok"
# Read the logs first: with pipefail, `docker logs | grep -q` fails when grep exits early.
app_logs=$(docker logs "$RUN_ID-app" 2>&1)
grep -q "20261126000000_init" <<<"$app_logs" || fail "migrations did not run"

echo "3. Runs as a non-root user"
[ "$(docker exec "$RUN_ID-app" id -u)" != "0" ] || fail "the app runs as root"

echo "4. Serves the app, its files and its auth gate"
login_page=$(curl -fsS "$base/login")
grep -qi "<html" <<<"$login_page" || fail "the login page is not served"
register_page=$(curl -fsS "$base/register")
grep -qi "<html" <<<"$register_page" || fail "the register page is not served"
curl -fsS "$base/files/officer-checklist.txt" >/dev/null || fail "public files are not served"
redirect=$(curl -s -o /dev/null -w '%{redirect_url}' "$base/dashboard")
[[ "$redirect" == */login\?callbackUrl=%2Fdashboard ]] ||
  fail "signed-out visitors are not sent to login from the dashboard (got '$redirect')"

register() {
  curl -s -o /dev/null -w '%{http_code}' -X POST "$base/api/register" \
    -H 'content-type: application/json' -d "$1"
}
[ "$(register '{}')" = "400" ] || fail "registration does not validate its input"
learner='{"memberNumber":"12345678","email":"smoke@example.com","name":"Smoke Test","acceptTerms":true}'
[ "$(register "$learner")" = "200" ] || fail "could not register a learner"
# The same answer again: the API never reveals what's already registered.
[ "$(register "$learner")" = "200" ] || fail "a repeat registration was answered differently"
count_rows() { docker exec "$RUN_ID-db" psql -U tli -d tli -tAc "select count(*) from \"$1\""; }
# No account until the emailed link is used; the details wait as one pending registration.
users=$(count_rows User)
pending=$(count_rows PendingRegistration)
[ "$users" = "0" ] && [ "$pending" = "1" ] ||
  fail "registration should leave 0 users and 1 pending (got $users and $pending)"

echo "5. Can write uploads, and only signed-in users read them"
docker exec "$RUN_ID-app" sh -c 'touch /app/uploads/.smoke && rm /app/uploads/.smoke' ||
  fail "the app cannot write to its uploads volume (/app/uploads)"
if docker exec "$RUN_ID-app" touch /app/.smoke 2>/dev/null; then
  fail "the app's filesystem is writable outside the uploads volume"
fi
upload_name="$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n').mp4"
code=$(curl -s -o /dev/null -w '%{http_code}' "$base/uploads/$upload_name")
[ "$code" = "401" ] || fail "GET /uploads/<name> without a session returned $code, not 401"
code=$(curl -s -o /dev/null -w '%{http_code}' "$base/uploads/..%2F..%2Fetc%2Fpasswd")
[ "$code" = "401" ] || [ "$code" = "404" ] || fail "a path-traversal upload name returned $code"
code=$(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'x-upload-name: a.mp4' \
  --data-binary 'not a video' "$base/api/admin/uploads/file.upload?for=video")
[ "$code" = "403" ] || fail "an upload without a session returned $code, not 403"

echo "6. Sends security headers and rate-limits registration"
# Read the headers first: with pipefail, `curl | grep -q` fails when grep exits early.
login_headers=$(curl -fsS -D - -o /dev/null "$base/login")
grep -qi '^content-security-policy:.*frame-ancestors' <<<"$login_headers" ||
  fail "the login page has no Content-Security-Policy"
grep -qi '^x-content-type-options: *nosniff' <<<"$login_headers" ||
  fail "the login page has no X-Content-Type-Options: nosniff"

# The limit is 40 an hour per client IP (RATE_LIMITS.registerPerIp in src/lib/rate-limit.ts) and
# the three registrations above came from this same address, so a 429 must turn up within 45.
limited=""
for _ in $(seq 1 45); do
  code=$(register '{}')
  if [ "$code" = "429" ]; then
    limited=yes
    break
  fi
  [ "$code" = "400" ] || fail "a bad registration returned $code, not 400 or 429"
done
[ -n "$limited" ] || fail "repeated registrations were never rate-limited (no 429)"
retry_headers=$(curl -s -D - -o /dev/null -X POST "$base/api/register" \
  -H 'content-type: application/json' -d '{}')
grep -qi '^retry-after: *[0-9]' <<<"$retry_headers" || fail "the 429 has no Retry-After header"

echo "Smoke test passed"
