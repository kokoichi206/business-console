CREATE TABLE analytics_days (
 scope TEXT NOT NULL,
 day TEXT NOT NULL,
 fetched INTEGER NOT NULL,
 payload TEXT NOT NULL,
 PRIMARY KEY(scope,day)
) STRICT;
CREATE TABLE analytics_runs (
 scope TEXT PRIMARY KEY,
 started INTEGER NOT NULL,
 finished INTEGER,
 error TEXT
) STRICT;
CREATE TABLE game_launches (
 scope TEXT NOT NULL,
 path TEXT NOT NULL,
 launched INTEGER NOT NULL,
 PRIMARY KEY(scope,path)
) STRICT;
