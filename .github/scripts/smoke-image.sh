#!/usr/bin/env bash
# Exercise the published image by digest without a host port or a real controller.
set -euo pipefail
image=${1:?expected an image reference}
data=$(docker volume create)
app=
controller=
cleanup() {
  if [[ -n $app ]]; then docker rm -f "$app" >/dev/null; fi
  if [[ -n $controller ]]; then docker rm -f "$controller" >/dev/null; fi
  docker volume rm "$data" >/dev/null
}
trap cleanup EXIT

# The image was pushed by digest moments before this job runs. GHCR can briefly
# answer a new manifest or its children with "manifest unknown" while the push
# propagates, so retry the pull before treating it as a failure.
for attempt in $(seq 1 18); do
  if docker pull "$image" >/dev/null 2>&1; then
    break
  fi
  if [[ $attempt -eq 18 ]]; then
    echo "image $image did not become pullable in time" >&2
    docker pull "$image" >&2 || true
    exit 1
  fi
  echo "image is not pullable yet (attempt $attempt/18), retrying" >&2
  sleep 5
done

check_console() {
  local initialized=$1
  docker exec "$app" sh -ec '
    get() { wget -q -T 2 -O - "http://127.0.0.1:3000$1"; }
    for i in $(seq 1 20); do
      if get /api/ready >/dev/null 2>&1; then break; fi
      sleep 0.25
    done
    get /api/ready >/dev/null
    get /api/system/status | grep -q "\"initialized\":$1"
    entry=$(get / | sed -n "s/.*src=\"\(\/assets\/[^\"]*\.js\)\".*/\1/p")
    test -n "$entry"
    set -o pipefail
    bytes=$(get "$entry" | wc -c)
    test "$bytes" -gt 0
  ' sh "$initialized"
}

# First run with an empty volume, using the image's normal command.
app=$(docker run -d --network none -v "$data:/app/data" "$image")
check_console false
docker stop "$app" >/dev/null
docker rm "$app" >/dev/null
app=

# Only /status is needed at startup. Keep the fixture and the app together
# on an isolated loopback interface, including across container replacements.
docker run --rm -i --network none -v "$data:/app/data" "$image" sh -e <<'FIXTURE'
cd /app/data
printf '%s' SyntheticControllerToken > authtoken.secret
cat >config.json <<'JSON'
{"initialized":true,"database":{"type":"sqlite","path":"/app/data/check.db"},"zerotier":{"url":"http://127.0.0.1:9993","tokenPath":"/app/data/authtoken.secret"}}
JSON
cat >respond <<'SH'
#!/bin/sh
while read -r line && [ "${#line}" -gt 1 ]; do :; done
printf 'HTTP/1.0 200 OK\r\nContent-Type: application/json\r\n\r\n{"online":true}'
SH
chmod +x respond
FIXTURE
controller=$(docker run -d --network none -v "$data:/app/data:ro" "$image" \
  nc -lk -s 127.0.0.1 -p 9993 -e /app/data/respond)
docker exec "$controller" sh -ec '
  for i in $(seq 1 20); do
    if wget -q -T 2 -O - http://127.0.0.1:9993/status 2>/dev/null | grep -q online; then exit 0; fi
    sleep 0.25
  done
  echo "Controller fixture did not start" >&2
  exit 1
'
for start in configured reopened; do
  echo "Checking $start instance"
  app=$(docker run -d --network "container:$controller" -v "$data:/app/data" "$image")
  check_console true
  docker exec "$app" test -s /app/data/check.db
  docker stop "$app" >/dev/null
  docker rm "$app" >/dev/null
  app=
done
