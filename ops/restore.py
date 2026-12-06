import argparse
from contextlib import closing
import os
from pathlib import Path
import sqlite3
import tempfile

parser = argparse.ArgumentParser()
parser.add_argument("backup", type=Path)
parser.add_argument("database", type=Path)
args = parser.parse_args()
backup = args.backup.resolve(strict=True)
database = args.database.resolve(strict=True)
if backup == database or database.name != "jadualcikgu.db":
    parser.error("Specify a distinct backup and the JadualCikgu database.")
if any(Path(str(database) + suffix).exists() for suffix in ("-wal", "-shm")):
    parser.error("The app must be stopped and the SQLite WAL must be closed.")
ident = database.stat()
with closing(sqlite3.connect(backup.as_uri() + "?mode=ro", uri=True)) as source:
    if source.execute("PRAGMA integrity_check").fetchone() != ("ok",):
        raise SystemExit("Backup integrity check failed.")
    if source.execute("PRAGMA user_version").fetchone()[0] not in (1, 2, 3, 4):
        raise SystemExit("Unsupported schema version.")
    with tempfile.NamedTemporaryFile(dir=database.parent, delete=False) as target:
        path = Path(target.name)
    try:
        with closing(sqlite3.connect(path)) as destination:
            source.backup(destination)
        os.chown(path, ident.st_uid, ident.st_gid)
        os.chmod(path, ident.st_mode & 0o777)
        os.replace(path, database)
    finally:
        path.unlink(missing_ok=True)
