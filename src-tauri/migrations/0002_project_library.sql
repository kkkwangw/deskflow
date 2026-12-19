ALTER TABLE library_items ADD COLUMN project_id TEXT;
CREATE INDEX IF NOT EXISTS idx_library_project ON library_items(project_id);
