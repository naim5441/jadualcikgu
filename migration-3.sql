BEGIN IMMEDIATE;
CREATE TABLE teacher_notes (
    workspace TEXT NOT NULL, teacher_id TEXT NOT NULL, version INTEGER NOT NULL,
    day INTEGER NOT NULL, start INTEGER NOT NULL, note TEXT NOT NULL,
    PRIMARY KEY (workspace, teacher_id, version, day, start),
    FOREIGN KEY (workspace, version) REFERENCES published(workspace, number)
);
PRAGMA user_version = 3;
COMMIT;
