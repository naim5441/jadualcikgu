#!/usr/bin/env bash
set -euo pipefail
umask 027

BASE=/opt/jadualcikgu
ORIGIN=https://erp.fluffyfa.my
PROXY=fluffyfa-erp-edge-1
CADDYFILE=/opt/bersihnow/releases/maid_platform/ops/tencent/Caddyfile
cd "$(dirname "$(realpath "$0")")/.."
RELEASE=$PWD

case "$RELEASE" in
    "$BASE"/releases/*) ;;
    *) echo "Run from a release under $BASE/releases." >&2; exit 2 ;;
esac

install -d -m 0750 "$BASE/config" "$BASE/backups"
exec 9>"$BASE/.deploy.lock"
flock -n 9

# Import only the selected secret from the existing container directly into a
# dedicated protected file. Preserve the app-specific file on future releases.
if [[ ! -s "$BASE/config/deepseek-key" ]]; then
    docker inspect nexabot-gpt-nexabot-gpt-1 | python3 -c '
import json, os, sys, tempfile
entries = json.load(sys.stdin)[0]["Config"]["Env"]
token = next((entry.split("=", 1)[1] for entry in entries if entry.startswith("DEEPSEEK_API_KEY=")), "").strip()
if not token:
    raise SystemExit("FluffyBot has no configured DeepSeek key.")
target = sys.argv[1]
with tempfile.NamedTemporaryFile(dir=os.path.dirname(target), delete=False) as file:
    file.write(token.encode("utf-8") + b"\n")
    os.fchown(file.fileno(), 0, 10001)
    os.fchmod(file.fileno(), 0o440)
os.replace(file.name, target)
' "$BASE/config/deepseek-key"
fi

export JADUAL_IMAGE="jadualcikgu:$(basename "$RELEASE")"
export APP_ORIGIN="$ORIGIN"
docker build --tag "$JADUAL_IMAGE" "$RELEASE"
docker compose -f "$RELEASE/ops/compose.yaml" up -d --wait --wait-timeout 90

if ! grep -Fq '# JadualCikgu AI (standalone)' "$CADDYFILE"; then
    backup=$(mktemp -d "$BASE/backups/edge-XXXXXXXX")
    cp -p "$CADDYFILE" "$backup/Caddyfile"
    python3 - "$backup/Caddyfile" "$RELEASE/ops/Caddyfile.snippet" "$backup/candidate" <<'PY'
from pathlib import Path
import sys
original, snippet, candidate = map(Path, sys.argv[1:])
data = original.read_text()
marker = "    @management remote_ip "
if data.count(marker) != 1 or "/jadualcikgu" in data:
    raise SystemExit("Unable to insert the route unambiguously.")
candidate.write_text(data.replace(marker, snippet.read_text().rstrip() + "\n\n" + marker, 1))
PY
    candidate_path="/tmp/jadual-$(basename "$backup").Caddyfile"
    docker cp "$backup/candidate" "$PROXY:$candidate_path"
    trap 'docker exec "$PROXY" rm -f "$candidate_path" >/dev/null 2>&1 || true' EXIT
    docker exec "$PROXY" caddy validate --config "$candidate_path" --adapter caddyfile
    cmp "$CADDYFILE" "$backup/Caddyfile"
    # Caddy bind-mounts this single file. Preserve its inode.
    cat "$backup/candidate" > "$CADDYFILE"
    if ! docker exec "$PROXY" caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile ||
       ! curl --fail --silent --show-error --retry 2 --max-time 12 "$ORIGIN/jadualcikgu/api/health"; then
        cat "$backup/Caddyfile" > "$CADDYFILE"
        docker exec "$PROXY" caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
        exit 1
    fi
    printf '\nCaddy backup: %s\n' "$backup/Caddyfile"
fi

curl --fail --silent --show-error --max-time 12 "$ORIGIN/jadualcikgu/api/health"
printf '\n'
ln -sfn "$RELEASE" "$BASE/current"
