CREATE TABLE `reader_favorites` (
	`reader_id` text NOT NULL,
	`poem_id` text NOT NULL,
	`saved_at` integer NOT NULL,
	PRIMARY KEY(`reader_id`, `poem_id`),
	FOREIGN KEY (`reader_id`) REFERENCES `readers`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`poem_id`) REFERENCES `poems`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_reader_favorites_poem` ON `reader_favorites` (`poem_id`);--> statement-breakpoint
CREATE TABLE `reader_sessions` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`reader_id` text NOT NULL,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`reader_id`) REFERENCES `readers`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_reader_sessions_expiry` ON `reader_sessions` (`expires_at`);--> statement-breakpoint
CREATE INDEX `idx_reader_sessions_user` ON `reader_sessions` (`reader_id`);--> statement-breakpoint
CREATE TABLE `readers` (
	`id` text PRIMARY KEY NOT NULL,
	`username` text NOT NULL,
	`name_key` text NOT NULL,
	`password_hash` text NOT NULL,
	`recovery_hash` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `readers_name_key_unique` ON `readers` (`name_key`);