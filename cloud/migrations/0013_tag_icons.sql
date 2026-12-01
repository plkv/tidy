-- An icon for a tag or an industry: a name from the Lucide set in
-- shared/tag-icons.js or an emoji. A tag without a row shows the base icon.
CREATE TABLE IF NOT EXISTS tag_icons (
  tag TEXT PRIMARY KEY,
  icon TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
