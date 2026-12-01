-- Library settings. Screenshots are retaken on request by default; website
-- checks run every 3 months.
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
INSERT OR IGNORE INTO settings(key, value) VALUES ('recapture', 'manual'), ('health_checks', 'quarterly');

-- Page fingerprint from the last screenshot, compared by the refresh action.
ALTER TABLE bookmarks ADD COLUMN page_fingerprint TEXT;

-- Imported libraries were checked and captured within a few days, so the next
-- round fell on a single day. Spread future checks over 90 days and screenshots
-- over 180 days, in a fixed pseudo-random order by row number, starting in an hour.
UPDATE jobs SET run_at = CAST(strftime('%s', 'now') AS INTEGER) * 1000 + 3600000
    + ((rowid * 2654435761) % 7776000000)
  WHERE type = 'health' AND status = 'scheduled'
  AND run_at > CAST(strftime('%s', 'now') AS INTEGER) * 1000;
UPDATE jobs SET run_at = CAST(strftime('%s', 'now') AS INTEGER) * 1000 + 3600000
    + ((rowid * 2654435761) % 15552000000)
  WHERE type = 'capture' AND status = 'scheduled'
  AND run_at > CAST(strftime('%s', 'now') AS INTEGER) * 1000;

-- The bookmark's next dates follow its scheduled rows, so the interface shows them.
UPDATE bookmarks SET next_check_at = (
    SELECT run_at FROM jobs WHERE bookmark_id = bookmarks.id AND type = 'health')
  WHERE id IN (SELECT bookmark_id FROM jobs WHERE type = 'health' AND status = 'scheduled');
UPDATE bookmarks SET next_screenshot_at = (
    SELECT run_at FROM jobs WHERE bookmark_id = bookmarks.id AND type = 'capture')
  WHERE id IN (SELECT bookmark_id FROM jobs WHERE type = 'capture' AND status = 'scheduled');
