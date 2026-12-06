BEGIN IMMEDIATE;
ALTER TABLE accounts ADD COLUMN admin_access INTEGER NOT NULL DEFAULT 0
    CHECK (admin_access IN (0, 1) AND (admin_access = 0 OR (role = 'teacher' AND teacher_id IS NOT NULL)));
PRAGMA user_version = 4;
COMMIT;
