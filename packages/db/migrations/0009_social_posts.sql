CREATE TABLE `social_accounts` (
	`account` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`organization` text NOT NULL,
	`channel` text NOT NULL,
	`user` text NOT NULL,
	`credential` text NOT NULL,
	`expires` text NOT NULL,
	`xCredential` text,
	`publish` integer DEFAULT false NOT NULL,
	`collect` integer DEFAULT false NOT NULL
) STRICT;
--> statement-breakpoint
CREATE UNIQUE INDEX `social_accounts_channel_unique` ON `social_accounts` (`channel`);--> statement-breakpoint
CREATE UNIQUE INDEX `social_accounts_user_unique` ON `social_accounts` (`user`);--> statement-breakpoint
CREATE TABLE `social_posts` (
	`id` text PRIMARY KEY NOT NULL,
	`account` text NOT NULL,
	`external_key` text NOT NULL,
	`fingerprint` text NOT NULL,
	`created` integer NOT NULL,
	`text` text NOT NULL,
	`url` text,
	`metadata` text NOT NULL,
	`scheduled` integer,
	`published` integer,
	`bufferId` text,
	`post_id` text,
	`status` text NOT NULL,
	`next` integer,
	`failures` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`account`) REFERENCES `social_accounts`(`account`) ON UPDATE no action ON DELETE no action
) STRICT;
--> statement-breakpoint
CREATE UNIQUE INDEX `social_posts_bufferId_unique` ON `social_posts` (`bufferId`);--> statement-breakpoint
CREATE UNIQUE INDEX `social_posts_post_id_unique` ON `social_posts` (`post_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `social_key` ON `social_posts` (`account`,`external_key`);--> statement-breakpoint
CREATE INDEX `social_due` ON `social_posts` (`next`);--> statement-breakpoint
CREATE TABLE `social_samples` (
	`id` text NOT NULL,
	`at` integer NOT NULL,
	`metrics` text,
	`error` text,
	PRIMARY KEY(`id`, `at`),
	FOREIGN KEY (`id`) REFERENCES `social_posts`(`id`) ON UPDATE no action ON DELETE no action
) STRICT;
