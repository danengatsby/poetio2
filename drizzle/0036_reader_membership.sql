CREATE TABLE `checkouts` (
	`reader_id` text PRIMARY KEY NOT NULL,
	`id` text NOT NULL,
	`state` text NOT NULL,
	`created` integer NOT NULL,
	`session` text,
	`url` text,
	FOREIGN KEY (`reader_id`) REFERENCES `readers`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `checkouts_id_unique` ON `checkouts` (`id`);--> statement-breakpoint
CREATE TABLE `reader_codes` (
	`seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`id` text NOT NULL,
	`reader_id` text NOT NULL,
	`purpose` text NOT NULL,
	`created` integer NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`reader_id`) REFERENCES `readers`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `reader_codes_id_unique` ON `reader_codes` (`id`);--> statement-breakpoint
CREATE INDEX `reader_codes_lookup` ON `reader_codes` (`reader_id`,`purpose`);--> statement-breakpoint
CREATE TABLE `reader_gifts` (
	`digest` text PRIMARY KEY NOT NULL,
	`expires` integer NOT NULL,
	`used` integer
);
--> statement-breakpoint
CREATE TABLE `reader_library` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`title` text NOT NULL,
	`author` text NOT NULL,
	`body` text NOT NULL,
	`created` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `reader_refunds` (
	`intent` text PRIMARY KEY NOT NULL,
	`amount` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `reader_tracks` (
	`seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`reader_id` text NOT NULL,
	`list` text NOT NULL,
	`audio_id` text NOT NULL,
	FOREIGN KEY (`reader_id`) REFERENCES `readers`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`audio_id`) REFERENCES `poem_audio`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `reader_tracks_user` ON `reader_tracks` (`reader_id`,`list`);--> statement-breakpoint
ALTER TABLE `readers` ADD `verified_at` integer;--> statement-breakpoint
ALTER TABLE `stripe_payments` ADD `source` text DEFAULT 'stripe' NOT NULL;--> statement-breakpoint
ALTER TABLE `stripe_payments` ADD `intent` text;--> statement-breakpoint
ALTER TABLE `stripe_payments` ADD `refunded` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `stripe_payments` ADD `duplicate` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `stripe_settings` ADD `api_key` text;