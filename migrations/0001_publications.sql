CREATE TABLE publications (
 channel TEXT NOT NULL,
 id TEXT NOT NULL,
 target TEXT NOT NULL,
 published TEXT NOT NULL,
 url TEXT NOT NULL,
 PRIMARY KEY(channel,id)
) STRICT;
CREATE TABLE observations (
 channel TEXT NOT NULL,
 id TEXT NOT NULL,
 name TEXT NOT NULL,
 at TEXT NOT NULL,
 value REAL NOT NULL,
 unit TEXT NOT NULL,
 PRIMARY KEY(channel,id,name,at,unit),
 FOREIGN KEY(channel,id) REFERENCES publications(channel,id)
) STRICT;
