ALTER TABLE bookmarks ADD COLUMN sources_json TEXT NOT NULL DEFAULT '[]';
UPDATE bookmarks SET sources_json=json_array(json_object('sourceId',source_id,'collectionId',source_collection_id,'collection',source_collection,'createdAt',created_at)) WHERE source_id IS NOT NULL OR source_collection IS NOT NULL;
