CREATE TABLE `google_accounts` (
	`service` text NOT NULL,
	`id` text NOT NULL,
	`name` text NOT NULL,
	`zone` text NOT NULL,
	`credential` text NOT NULL,
	`attempted` integer,
	`fetched` integer,
	`report` text,
	PRIMARY KEY(`service`, `id`)
) STRICT;
