ALTER TABLE backups ADD COLUMN file_name TEXT NULL;
ALTER TABLE backups ADD COLUMN file_size INTEGER NOT NULL DEFAULT 0;
ALTER TABLE backups ADD COLUMN source_type TEXT NOT NULL DEFAULT 'legacy';
ALTER TABLE backups ADD COLUMN restore_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE backups ADD COLUMN last_restored_at TEXT NULL;

UPDATE backups
SET file_size = COALESCE(file_size, 0),
    source_type = CASE
      WHEN source_type IS NULL OR TRIM(source_type) = '' THEN 'legacy'
      ELSE source_type
    END,
    restore_count = COALESCE(restore_count, 0);

CREATE INDEX IF NOT EXISTS idx_backups_created_at ON backups(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_backups_source_type_created_at ON backups(source_type, created_at DESC);
