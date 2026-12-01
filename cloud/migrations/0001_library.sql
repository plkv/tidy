CREATE TABLE IF NOT EXISTS bookmarks (
  id TEXT PRIMARY KEY, url TEXT NOT NULL UNIQUE, capture_url TEXT NOT NULL,
  title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', content TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL, archived_at INTEGER,
  health TEXT NOT NULL DEFAULT 'unknown', failure_count INTEGER NOT NULL DEFAULT 0,
  checked_at INTEGER, next_check_at INTEGER NOT NULL, http_status INTEGER, health_error TEXT,
  screenshot TEXT, screenshot_at INTEGER, next_screenshot_at INTEGER NOT NULL,
  capture_error TEXT, tags_locked INTEGER NOT NULL DEFAULT 0, tagged_at INTEGER, tag_error TEXT
);
CREATE TABLE IF NOT EXISTS bookmark_tags (
  bookmark_id TEXT NOT NULL REFERENCES bookmarks(id), tag TEXT NOT NULL, source TEXT NOT NULL,
  PRIMARY KEY(bookmark_id, tag)
);
CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY, bookmark_id TEXT NOT NULL REFERENCES bookmarks(id), type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued', attempts INTEGER NOT NULL DEFAULT 0,
  run_at INTEGER NOT NULL, lease_until INTEGER, error TEXT,
  UNIQUE(bookmark_id, type)
);
CREATE INDEX IF NOT EXISTS jobs_due ON jobs(status, run_at);
CREATE INDEX IF NOT EXISTS bookmark_health_due ON bookmarks(next_check_at);
CREATE INDEX IF NOT EXISTS bookmark_capture_due ON bookmarks(next_screenshot_at);
CREATE TABLE IF NOT EXISTS health_history (
  id INTEGER PRIMARY KEY, bookmark_id TEXT NOT NULL REFERENCES bookmarks(id),
  checked_at INTEGER NOT NULL, status INTEGER, outcome TEXT NOT NULL, error TEXT
);
CREATE TABLE IF NOT EXISTS daily_usage (
  day TEXT NOT NULL, kind TEXT NOT NULL, amount INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(day, kind)
);
CREATE TABLE IF NOT EXISTS locks (name TEXT PRIMARY KEY, owner TEXT NOT NULL, lease_until INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY, value INTEGER NOT NULL);
INSERT OR IGNORE INTO metadata(key,value) VALUES('revision',0);
CREATE TRIGGER IF NOT EXISTS bookmark_insert_revision AFTER INSERT ON bookmarks BEGIN UPDATE metadata SET value=value+1 WHERE key='revision'; END;
CREATE TRIGGER IF NOT EXISTS bookmark_update_revision AFTER UPDATE ON bookmarks BEGIN UPDATE metadata SET value=value+1 WHERE key='revision'; END;
CREATE TRIGGER IF NOT EXISTS tag_insert_revision AFTER INSERT ON bookmark_tags BEGIN UPDATE metadata SET value=value+1 WHERE key='revision'; END;
CREATE TRIGGER IF NOT EXISTS tag_delete_revision AFTER DELETE ON bookmark_tags BEGIN UPDATE metadata SET value=value+1 WHERE key='revision'; END;
CREATE TRIGGER IF NOT EXISTS job_insert_revision AFTER INSERT ON jobs BEGIN UPDATE metadata SET value=value+1 WHERE key='revision'; END;
CREATE TRIGGER IF NOT EXISTS job_update_revision AFTER UPDATE ON jobs WHEN OLD.status<>NEW.status OR COALESCE(OLD.error,'')<>COALESCE(NEW.error,'') BEGIN UPDATE metadata SET value=value+1 WHERE key='revision'; END;
