CREATE TABLE `audience_days` (
	`scope` text NOT NULL,
	`day` text NOT NULL,
	`fetched` integer NOT NULL,
	`payload` text NOT NULL,
	PRIMARY KEY(`scope`, `day`)
) STRICT;
