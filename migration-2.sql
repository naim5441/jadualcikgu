BEGIN IMMEDIATE;
ALTER TABLE accounts ADD COLUMN role TEXT NOT NULL DEFAULT 'admin' CHECK (role IN ('admin', 'teacher'));
ALTER TABLE accounts ADD COLUMN teacher_id TEXT;
CREATE UNIQUE INDEX one_teacher_account ON accounts(workspace, teacher_id) WHERE role='teacher';
CREATE TABLE teacher_invites (
    digest TEXT PRIMARY KEY, workspace TEXT NOT NULL REFERENCES workspaces(id),
    teacher_id TEXT NOT NULL, email TEXT NOT NULL, expiry INTEGER NOT NULL,
    UNIQUE (workspace, teacher_id)
);
CREATE TABLE teacher_photos (
    workspace TEXT NOT NULL REFERENCES workspaces(id), teacher_id TEXT NOT NULL,
    image BLOB NOT NULL, PRIMARY KEY (workspace, teacher_id)
);
CREATE TABLE teacher_shares (
    digest TEXT PRIMARY KEY, workspace TEXT NOT NULL REFERENCES workspaces(id),
    teacher_id TEXT NOT NULL, expiry INTEGER NOT NULL, UNIQUE (workspace, teacher_id)
);
PRAGMA user_version = 2;
COMMIT;
