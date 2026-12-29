CREATE TABLE monitor_samples (
 scope TEXT NOT NULL,
 kind TEXT NOT NULL,
 observed INTEGER NOT NULL,
 payload TEXT,
 PRIMARY KEY(scope,kind,observed)
) STRICT;
