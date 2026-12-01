-- A deleted bookmark keeps its row in the change feed with a newer number, so
-- clients and the saved copy learn that it is gone: a changed id that no longer
-- has a bookmark is removed.
CREATE TRIGGER IF NOT EXISTS feed_bookmark_delete AFTER DELETE ON bookmarks BEGIN
  UPDATE changed_bookmarks SET seq=(SELECT MAX(seq) + 1 FROM changed_bookmarks) WHERE bookmark_id=OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS bookmark_delete_revision AFTER DELETE ON bookmarks BEGIN
  UPDATE metadata SET value=value+1 WHERE key='revision';
END;
