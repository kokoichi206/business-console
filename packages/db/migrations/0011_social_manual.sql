CREATE TABLE `social_manual` (
	`account` text NOT NULL,
	`post_id` text NOT NULL,
	`title` text,
	`published` integer NOT NULL,
	`at` integer NOT NULL,
	`source` text NOT NULL,
	`resolution` text NOT NULL,
	`valuesJson` text NOT NULL,
	`imported` integer NOT NULL,
	`exported` integer,
	PRIMARY KEY(`account`, `post_id`, `at`, `source`, `resolution`),
	FOREIGN KEY (`account`) REFERENCES `social_accounts`(`account`) ON UPDATE no action ON DELETE no action
) STRICT;
--> statement-breakpoint
ALTER TABLE `social_samples` ADD `exported` integer;