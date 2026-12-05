CREATE TABLE `order_requests` (
	`seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`id` text NOT NULL,
	`attempt_key` text NOT NULL,
	`request_hash` text NOT NULL,
	`confirm_key` text NOT NULL,
	`email` text NOT NULL,
	`phone` text NOT NULL,
	`language` text DEFAULT 'ro' NOT NULL,
	`payload` text NOT NULL,
	`summary` text NOT NULL,
	`order_id` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `order_requests_id_unique` ON `order_requests` (`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `order_requests_attempt_key_unique` ON `order_requests` (`attempt_key`);--> statement-breakpoint
CREATE INDEX `idx_order_requests_created_at` ON `order_requests` (`created_at`);