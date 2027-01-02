CREATE TABLE `bi_query_tags` (
	`queryId` text NOT NULL,
	`tag` text NOT NULL,
	PRIMARY KEY(`queryId`, `tag`),
	FOREIGN KEY (`queryId`) REFERENCES `bi_queries`(`id`) ON UPDATE no action ON DELETE cascade
) STRICT;
--> statement-breakpoint
CREATE INDEX `bi_tag_queries` ON `bi_query_tags` (`tag`,`queryId`);