CREATE INDEX IF NOT EXISTS jobs_type_due ON jobs(status,type,run_at);
CREATE INDEX IF NOT EXISTS tag_name ON bookmark_tags(tag);
