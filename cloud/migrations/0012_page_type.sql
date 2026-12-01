-- Which page of a site was saved (home, article, pricing...). Existing rows are
-- filled from their address by a one-off script, not here.
ALTER TABLE bookmarks ADD COLUMN page_type TEXT;
