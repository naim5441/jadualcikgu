CREATE TABLE IF NOT EXISTS workspaces (
    id TEXT PRIMARY KEY, data TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0,
    draft TEXT, logo BLOB
);
CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, password TEXT NOT NULL,
    workspace TEXT NOT NULL REFERENCES workspaces(id)
);
CREATE TABLE IF NOT EXISTS invites (digest TEXT PRIMARY KEY, expiry INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (
    digest TEXT PRIMARY KEY, account TEXT NOT NULL REFERENCES accounts(id), expiry INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS published (
    workspace TEXT NOT NULL REFERENCES workspaces(id), number INTEGER NOT NULL, created INTEGER NOT NULL,
    data TEXT NOT NULL, lessons TEXT NOT NULL, logo BLOB, PRIMARY KEY (workspace, number)
);
CREATE TABLE IF NOT EXISTS usage (
    workspace TEXT NOT NULL REFERENCES workspaces(id), date TEXT NOT NULL, calls INTEGER NOT NULL,
    PRIMARY KEY (workspace, date)
);
PRAGMA user_version = 1;
