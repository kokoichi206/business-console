CREATE TABLE `bi_queries` (
	`id` text PRIMARY KEY NOT NULL,
	`revision` text NOT NULL,
	`definition` text NOT NULL,
	`result` text,
	`updated` integer,
	`through` text,
	`attempted` integer,
	`failure` text,
	`lease` text
) STRICT;
--> statement-breakpoint
CREATE TABLE `bi_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`queryId` text NOT NULL,
	`started` integer NOT NULL,
	`finished` integer NOT NULL,
	`failure` text,
	`rows` integer,
	`bytes` integer,
	FOREIGN KEY (`queryId`) REFERENCES `bi_queries`(`id`) ON UPDATE no action ON DELETE cascade
) STRICT;
