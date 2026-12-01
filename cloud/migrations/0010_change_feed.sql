-- Change feed: the latest change number per bookmark. Triggers update then insert
-- instead of REPLACE, because an outer statement's conflict policy overrides one
-- inside a trigger.
-- Clients and the snapshot
-- read only rows with a newer number, so cost follows changes, not library size.
CREATE TABLE IF NOT EXISTS changed_bookmarks (
  bookmark_id TEXT PRIMARY KEY,
  seq INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS changed_seq ON changed_bookmarks(seq);
CREATE INDEX IF NOT EXISTS jobs_type_due ON jobs(status, type, run_at);
CREATE INDEX IF NOT EXISTS tag_name ON bookmark_tags(tag);

-- Recurring checks and captures stay as one scheduled row per bookmark, due at the
-- bookmark's next date. The scheduler promotes due rows by index instead of
-- scanning every bookmark.
UPDATE jobs SET status='scheduled', lease_until=NULL,
  run_at=COALESCE((SELECT next_check_at FROM bookmarks WHERE id=jobs.bookmark_id), run_at)
  WHERE type='health' AND status IN ('done','failed');
UPDATE jobs SET status='scheduled', lease_until=NULL,
  run_at=COALESCE((SELECT next_screenshot_at FROM bookmarks WHERE id=jobs.bookmark_id), run_at)
  WHERE type='capture' AND status IN ('done','failed');
INSERT OR IGNORE INTO jobs(id, bookmark_id, type, status, run_at)
  SELECT lower(hex(randomblob(16))), id, 'health', 'scheduled', next_check_at FROM bookmarks;
INSERT OR IGNORE INTO jobs(id, bookmark_id, type, status, run_at)
  SELECT lower(hex(randomblob(16))), id, 'capture', 'scheduled', next_screenshot_at FROM bookmarks;
INSERT OR IGNORE INTO jobs(id, bookmark_id, type, status, run_at)
  SELECT lower(hex(randomblob(16))), id, 'tag', 'queued', created_at FROM bookmarks
  WHERE (content<>'' OR description<>'') AND tags_locked=0 AND tagged_at IS NULL;
UPDATE jobs SET status='archived', lease_until=NULL
  WHERE status IN ('scheduled','queued','failed')
  AND bookmark_id IN (SELECT id FROM bookmarks WHERE archived_at IS NOT NULL);

-- Classification jobs that failed because the cloud model call was missing are
-- retried with the restored classifier.
UPDATE bookmarks SET tagged_at=NULL, tag_error=NULL
  WHERE tag_error LIKE '%generateClassification%' AND tags_locked=0;
UPDATE jobs SET status='queued', attempts=0, lease_until=NULL, error=NULL
  WHERE type='tag' AND error LIKE '%generateClassification%'
  AND bookmark_id IN (SELECT id FROM bookmarks WHERE archived_at IS NULL AND tags_locked=0);

INSERT OR IGNORE INTO changed_bookmarks(bookmark_id, seq) SELECT id, 1 FROM bookmarks;

CREATE TRIGGER IF NOT EXISTS feed_bookmark_insert AFTER INSERT ON bookmarks BEGIN
  UPDATE changed_bookmarks SET seq=(SELECT MAX(seq) + 1 FROM changed_bookmarks) WHERE bookmark_id=NEW.id;
  INSERT INTO changed_bookmarks(bookmark_id, seq)
    SELECT NEW.id, (SELECT COALESCE(MAX(seq), 0) + 1 FROM changed_bookmarks)
    WHERE NOT EXISTS(SELECT 1 FROM changed_bookmarks WHERE bookmark_id=NEW.id);
END;
CREATE TRIGGER IF NOT EXISTS feed_bookmark_update AFTER UPDATE ON bookmarks BEGIN
  UPDATE changed_bookmarks SET seq=(SELECT MAX(seq) + 1 FROM changed_bookmarks) WHERE bookmark_id=NEW.id;
  INSERT INTO changed_bookmarks(bookmark_id, seq)
    SELECT NEW.id, (SELECT COALESCE(MAX(seq), 0) + 1 FROM changed_bookmarks)
    WHERE NOT EXISTS(SELECT 1 FROM changed_bookmarks WHERE bookmark_id=NEW.id);
END;
CREATE TRIGGER IF NOT EXISTS feed_tag_insert AFTER INSERT ON bookmark_tags BEGIN
  UPDATE changed_bookmarks SET seq=(SELECT MAX(seq) + 1 FROM changed_bookmarks) WHERE bookmark_id=NEW.bookmark_id;
  INSERT INTO changed_bookmarks(bookmark_id, seq)
    SELECT NEW.bookmark_id, (SELECT COALESCE(MAX(seq), 0) + 1 FROM changed_bookmarks)
    WHERE NOT EXISTS(SELECT 1 FROM changed_bookmarks WHERE bookmark_id=NEW.bookmark_id);
END;
CREATE TRIGGER IF NOT EXISTS feed_tag_delete AFTER DELETE ON bookmark_tags BEGIN
  UPDATE changed_bookmarks SET seq=(SELECT MAX(seq) + 1 FROM changed_bookmarks) WHERE bookmark_id=OLD.bookmark_id;
  INSERT INTO changed_bookmarks(bookmark_id, seq)
    SELECT OLD.bookmark_id, (SELECT COALESCE(MAX(seq), 0) + 1 FROM changed_bookmarks)
    WHERE NOT EXISTS(SELECT 1 FROM changed_bookmarks WHERE bookmark_id=OLD.bookmark_id);
END;
CREATE TRIGGER IF NOT EXISTS feed_job_insert AFTER INSERT ON jobs
  WHEN NEW.status IN ('queued','running','failed') BEGIN
  UPDATE changed_bookmarks SET seq=(SELECT MAX(seq) + 1 FROM changed_bookmarks) WHERE bookmark_id=NEW.bookmark_id;
  INSERT INTO changed_bookmarks(bookmark_id, seq)
    SELECT NEW.bookmark_id, (SELECT COALESCE(MAX(seq), 0) + 1 FROM changed_bookmarks)
    WHERE NOT EXISTS(SELECT 1 FROM changed_bookmarks WHERE bookmark_id=NEW.bookmark_id);
END;
-- Only job states shown in the interface (queued, running, failed) affect the view.
CREATE TRIGGER IF NOT EXISTS feed_job_update AFTER UPDATE ON jobs
  WHEN (OLD.status<>NEW.status OR COALESCE(OLD.error,'')<>COALESCE(NEW.error,''))
  AND (OLD.status IN ('queued','running','failed') OR NEW.status IN ('queued','running','failed')) BEGIN
  UPDATE changed_bookmarks SET seq=(SELECT MAX(seq) + 1 FROM changed_bookmarks) WHERE bookmark_id=NEW.bookmark_id;
  INSERT INTO changed_bookmarks(bookmark_id, seq)
    SELECT NEW.bookmark_id, (SELECT COALESCE(MAX(seq), 0) + 1 FROM changed_bookmarks)
    WHERE NOT EXISTS(SELECT 1 FROM changed_bookmarks WHERE bookmark_id=NEW.bookmark_id);
END;

-- Archived bookmarks park their jobs so due rows never block the scheduler.
CREATE TRIGGER IF NOT EXISTS archive_parks_jobs AFTER UPDATE OF archived_at ON bookmarks
  WHEN NEW.archived_at IS NOT NULL AND OLD.archived_at IS NULL BEGIN
  UPDATE jobs SET status='archived', lease_until=NULL
    WHERE bookmark_id=NEW.id AND status IN ('scheduled','queued','failed');
END;
CREATE TRIGGER IF NOT EXISTS restore_resumes_jobs AFTER UPDATE OF archived_at ON bookmarks
  WHEN NEW.archived_at IS NULL AND OLD.archived_at IS NOT NULL BEGIN
  UPDATE jobs SET status=CASE type WHEN 'tag' THEN 'queued' ELSE 'scheduled' END
    WHERE bookmark_id=NEW.id AND status='archived';
END;
