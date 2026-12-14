#!/usr/bin/env bash
# Smoke test a built CareLane image: it starts in production mode, migrates,
# serves the app, refuses anonymous access to data, runs as a non-root user and
# carries the version in version.js.
#
#   scripts/smoke.sh carelane:release
set -euo pipefail

IMAGE="${1:?usage: scripts/smoke.sh <image>}"
NAME="carelane-smoke-$$"
PORT="${SMOKE_PORT:-18778}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

cleanup() {
  docker logs "$NAME" > smoke.log 2>&1 || true
  docker rm -f "$NAME" > /dev/null 2>&1 || true
}
trap cleanup EXIT

# Throwaway secrets: the container is deleted at the end.
docker run -d --name "$NAME" -p "127.0.0.1:${PORT}:3778" \
  -e SESSION_SECRET="smoke-session-$(date +%s%N)" \
  -e ENCRYPTION_SECRET="smoke-encryption-$(date +%s%N)" \
  -e DEFAULT_PASSWORD="smoke-password-$(date +%s%N)" \
  -e BACKUP_ENABLED=false \
  "$IMAGE" > /dev/null

for _ in $(seq 1 30); do
  if curl -fsS "http://localhost:${PORT}/healthz" > /dev/null 2>&1; then
    echo "healthy"
    break
  fi
  sleep 2
done
curl -fsS "http://localhost:${PORT}/healthz" > /dev/null || { docker logs "$NAME"; exit 1; }

# Output is captured before grepping: with pipefail, `cmd | grep -q` fails
# whenever grep exits early and cmd is killed by SIGPIPE.
echo "serves the app"
page=$(curl -fsS "http://localhost:${PORT}/login")
grep -q '<div id="app">' <<< "$page"

echo "serves the self-hosted font"
code=$(curl -s -o /dev/null -w '%{http_code}' "http://localhost:${PORT}/fonts/geist-1.8.1-variable.woff2")
test "$code" = "200" || { echo "expected 200 for the font, got $code"; exit 1; }

echo "refuses anonymous access to data"
code=$(curl -s -o /dev/null -w '%{http_code}' "http://localhost:${PORT}/api/v1/clients")
test "$code" = "401" || { echo "expected 401, got $code"; exit 1; }

echo "reports the version in version.js"
want=$(sed -nE "s/^export const VERSION = '([^']+)'.*/\1/p" "$ROOT/version.js")
got=$(docker exec "$NAME" node -e "import('/app/version.js').then(m => console.log(m.VERSION))")
test "$got" = "$want" || { echo "expected $want, image says $got"; exit 1; }

echo "runs as a non-root user"
pid1_uid=$(docker exec "$NAME" sh -c "awk '/^Uid:/ {print \$2}' /proc/1/status")
test "$pid1_uid" != "0" || { echo "the app runs as root"; exit 1; }

echo "smoke test passed"
