CREATE TABLE site_reports (
 scope TEXT PRIMARY KEY,
 attempted INTEGER NOT NULL,
 fetched INTEGER,
 payload TEXT
) STRICT;
