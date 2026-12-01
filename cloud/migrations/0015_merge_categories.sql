-- Fifteen categories become eleven (2026-11-26). Agency and Portfolio were the
-- same thing to the owner, Inspiration and Directory both list other sites,
-- and AI tools are tools with the AI industry. Web app mixed browser tools
-- with product landings, so its sites are classified again by the model.

-- An AI tool keeps what made it one as its industry.
INSERT OR IGNORE INTO bookmark_tags(bookmark_id, tag, source)
  SELECT id, 'ai', 'industry' FROM bookmarks WHERE site_type = 'ai-tools';

UPDATE bookmarks SET site_type = 'portfolio' WHERE site_type = 'agency';
UPDATE bookmarks SET site_type = 'collection'
  WHERE site_type IN ('inspiration', 'directory');
UPDATE bookmarks SET site_type = 'tools' WHERE site_type = 'ai-tools';

-- Web app: no category until the model picks Tools or Landing; an owner's
-- own choice of Web app is let go too, since the category is gone. A site
-- without text is read by the tag job itself.
INSERT INTO jobs(id, bookmark_id, type, status, run_at)
  SELECT lower(hex(randomblob(16))), id, 'tag', 'queued', 0 FROM bookmarks
  WHERE site_type = 'app' AND tags_locked = 0 AND archived_at IS NULL
  ON CONFLICT(bookmark_id, type) DO UPDATE SET
    status = 'queued', attempts = 0, run_at = 0, lease_until = NULL, error = NULL;
UPDATE bookmarks SET site_type = NULL, site_type_locked = 0, tagged_at = NULL
  WHERE site_type = 'app';
