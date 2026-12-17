# Deploy JadualCikgu AI

The Docker Compose setup runs JadualCikgu on a shared network with an HTTPS reverse proxy. It stores school records in a dedicated SQLite volume. Run the commands from the repository root on a Linux Docker host with Docker Compose v2.

## Configure the host

Set your public HTTPS origin without a path and the name of an existing Docker network shared with your reverse proxy. Set `JADUAL_IMAGE` to a distinct tag for each release so you can restart the previous build if necessary.

```bash
export APP_ORIGIN='https://school.example.org'
export EDGE_NETWORK='school-web'
export JADUAL_IMAGE='jadualcikgu:release-1'
```

If you create a new network with `docker network create "$EDGE_NETWORK"`, configure your proxy to join it. Configure the proxy to forward `/jadualcikgu/` to the `jadualcikgu` service on port `8785`, preserving the path. If you set a different `APP_PREFIX`, update the proxy routes to match. Validate your proxy configuration before reloading. [Caddy example](ops/Caddyfile.snippet) · [NGINX example](ops/nginx-location.example.conf)

## Start the app

```bash
docker compose -f ops/compose.yaml up -d --build --wait --wait-timeout 90
curl --fail --silent --show-error "$APP_ORIGIN${APP_PREFIX:-/jadualcikgu}/api/health"
```

To enable the AI features, store a DeepSeek API key in a protected file outside the checkout. On a conventional Linux Docker host, use ownership `root:10001` and mode `0440` so the app can read it. Set `JADUAL_KEY_FILE` to its absolute path and include the AI Compose file when starting or updating the service. The mount is read-only. Recreate the service after replacing the key file so the container sees the new file. [DeepSeek API Keys](https://platform.deepseek.com/api_keys)

```bash
export JADUAL_KEY_FILE='/path/to/your/private/deepseek-key'
docker compose -f ops/compose.yaml -f ops/compose.ai.yaml up -d --build --wait --wait-timeout 90
```

Use the same Compose project name and file list for subsequent operations. If your deployment includes AI, append `-f ops/compose.ai.yaml` after `-f ops/compose.yaml` in the commands below.

## Invite an administrator

```bash
docker compose -f ops/compose.yaml exec -T jadualcikgu python app.py invite
```

Each invitation is single use and expires after 24 hours. The recipient enters the code under **Log masuk / daftar → Daftar sekolah dengan jemputan**.

## Back up and restore

An online SQLite backup includes committed WAL transactions and school logos. Run the backup on the Docker host before an upgrade. Store backups outside the checkout with access restricted to operators. Use a shell that can read the Docker volume and create files in the backup directory.

```bash
container=$(docker compose -f ops/compose.yaml ps -q jadualcikgu)
volume=$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Name}}{{end}}{{end}}' "$container")
data_dir=$(docker volume inspect --format '{{.Mountpoint}}' "$volume")
backup_dir='/path/to/private/backups'
install -d -m 0700 "$backup_dir"
(umask 077; python3 ops/backup.py "$data_dir/jadualcikgu.db" \
  "$backup_dir/db-$(date -u +%Y%m%dT%H%M%SZ).sqlite3")
```

To restore, take a fresh backup, stop the JadualCikgu service and verify that no other process is using its database. If SQLite left `-wal` or `-shm` files after shutdown, close the WAL with the checkpoint below. Run these commands as a user able to preserve the database's ownership. Start the app and verify the health endpoint and school records. [Restore verification](TESTING.md)

```bash
docker compose -f ops/compose.yaml stop jadualcikgu
python3 - "$data_dir/jadualcikgu.db" <<'PY'
from contextlib import closing
from pathlib import Path
import sqlite3
import sys

database = Path(sys.argv[1]).resolve(strict=True)
with closing(sqlite3.connect(database.as_uri() + "?mode=rw", uri=True)) as db:
    if db.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchone()[0]:
        raise SystemExit("Database is busy. Check that all connections are closed.")
PY
python3 ops/restore.py '/path/to/chosen-backup.sqlite3' "$data_dir/jadualcikgu.db"
docker compose -f ops/compose.yaml up -d --wait
```

For rollback, keep the previous image and a backup from before the upgrade. SQLite schema version 4, introduced in v0.3.19, requires a compatible release. Scanned curriculum records also require v0.3.17 or later. When reverting across either change, save a fresh recovery backup before restoring the pre-upgrade database. Restoring that database rolls back school changes since the backup.
