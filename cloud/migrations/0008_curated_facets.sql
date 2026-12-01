ALTER TABLE bookmarks ADD COLUMN site_type_locked INTEGER NOT NULL DEFAULT 0;
ALTER TABLE bookmarks ADD COLUMN industry_locked INTEGER NOT NULL DEFAULT 0;
UPDATE bookmarks SET site_type_locked=tags_locked,industry_locked=tags_locked;
ALTER TABLE bookmarks ADD COLUMN fonts_locked INTEGER NOT NULL DEFAULT 0;
ALTER TABLE bookmarks ADD COLUMN detected_fonts_json TEXT NOT NULL DEFAULT '[]';
UPDATE bookmarks SET detected_fonts_json=fonts_json;
