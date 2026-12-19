CREATE TABLE `receipts` (
	`slot` text PRIMARY KEY NOT NULL,
	`box` text,
	`expires` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `expiry` ON `receipts` (`expires`);