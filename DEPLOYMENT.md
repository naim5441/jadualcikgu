# FluffyBot hosting

The pilot uses the existing Tencent Ubuntu 24.04 host and Caddy/TLS origin. The app is at [erp.fluffyfa.my/jadualcikgu/](https://erp.fluffyfa.my/jadualcikgu/). The health check is `/jadualcikgu/api/health`. Docker Compose project `jadualcikgu` uses a 0.65 CPU cap, 384 MiB RAM limit and no host port. The existing edge network supplies reverse proxy connectivity.

## Release and access

Place an archive of the tested source in a new `/opt/jadualcikgu/releases/<release>` directory and run its `ops/deploy-fluffybot.sh` as the host operator. The script builds the selected release, starts the isolated app and checks readiness. On first publication it backs up the Caddyfile, validates the candidate and reloads Caddy. It restores the backup if the new route fails its immediate health check. Keep the previous release and image available while verifying upgrades.

The first deployment imports only the DeepSeek API credential from the current FluffyBot environment into `/opt/jadualcikgu/config/deepseek-key`. The mount is read-only, with host mode `0440`, owner root and app group `10001`. Replacing or rotating the source credential does not automatically rotate the app's copy. Use a protected operator shell to update the dedicated key file, preserve its mode and ownership, then recreate only the JadualCikgu container so the mount sees the replacement.

Issue one invitation per administrator. Each invite is single use and expires after 24 hours.

```bash
sudo docker exec jadualcikgu-jadualcikgu-1 python app.py invite
```

The recipient enters the code using **Log masuk / daftar → Daftar dengan jemputan**. Operators may send the designated recipient a link ending in `#jemputan=CODE`. The fragment is removed from the address bar on load.

## Back up and restore

An online SQLite backup includes both the current data and the effects of committed WAL transactions. School logos live in the database. Keep the app's database backup and protected configuration under the same independent retention policy. Restrict access to the backup directory because it contains school records.

```bash
sudo bash -c '
  set -eu
  umask 077
  volume=$(docker volume inspect --format "{{.Mountpoint}}" jadualcikgu_records)
  python3 /opt/jadualcikgu/current/ops/backup.py \
    "$volume/jadualcikgu.db" "/opt/jadualcikgu/backups/db-$(date -u +%Y%m%dT%H%M%SZ).sqlite3"
'
```

For recovery, take a fresh backup of the current database and stop only the JadualCikgu container. Use `ops/restore.py` as root with the selected backup and the exact database path from the volume. Start the app, check `/api/health`, and inspect the school workspace and published version. A restore rehearsal against a temporary database is documented in [testing](TESTING.md).

To roll back from v0.2 to v0.1, snapshot the current live database for forward recovery, stop the app and restore the backup taken immediately before v0.2. Then run the previous release's Compose file with its matching `JADUAL_IMAGE` and the same `APP_ORIGIN`. Restoring the earlier database rolls back changes since that backup. The v0.2 binary migrates v0.1 databases automatically on startup.

v0.3 retains SQLite schema version 3 and adds fields to the workspace JSON. Back up the database before reverting to v0.2. Changes to a workspace made in v0.2 can discard its newer curriculum fields.

v0.3.17 adds a scanned-document source type to curriculum records. Releases through v0.3.16 cannot read workspaces containing this source type. If rollback is required after scanned curriculum data has been saved, export or back up the new state and use a backup taken before the upgrade.

v0.3.19 migrates SQLite to schema version 4 when the container starts, preserving existing accounts and sessions. Take and verify an online backup before deploying. To roll back to v0.3.18, take a new recovery backup and restore the pre-upgrade version 3 backup before starting the older image.

To remove the route entirely, restore its recorded Caddy backup after reconciling any later routing edits, validate the result and gracefully reload the edge. Stop only the JadualCikgu app. Keep the records volume for retention or recovery.
