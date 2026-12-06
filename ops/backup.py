import argparse
from contextlib import closing
from pathlib import Path
import sqlite3

parser = argparse.ArgumentParser()
parser.add_argument("source", type=Path)
parser.add_argument("destination", type=Path)
args = parser.parse_args()
if not args.source.is_file():
    parser.error("The source database does not exist.")
if args.destination.exists():
    parser.error("Use a new destination. The backup script never overwrites a database.")
with closing(sqlite3.connect(args.source.resolve().as_uri() + "?mode=ro", uri=True)) as source:
    with closing(sqlite3.connect(args.destination)) as destination:
        source.backup(destination)
        if destination.execute("PRAGMA integrity_check").fetchone() != ("ok",):
            raise RuntimeError("SQLite integrity check failed")
