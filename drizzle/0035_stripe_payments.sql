CREATE TABLE `stripe_payments` (
	`seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`mode` text NOT NULL,
	`event_id` text NOT NULL,
	`session_id` text NOT NULL,
	`reader_id` text,
	`trial` text,
	`amount` integer NOT NULL,
	`currency` text NOT NULL,
	`confirmed_at` integer NOT NULL,
	FOREIGN KEY (`reader_id`) REFERENCES `readers`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`trial`) REFERENCES `stripe_trials`(`reference`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "payment_environment" CHECK(("stripe_payments"."mode"='live' and "stripe_payments"."trial" is null) or ("stripe_payments"."mode" in ('test','simulation') and "stripe_payments"."reader_id" is null and "stripe_payments"."trial" is not null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `stripe_payments_event_id_unique` ON `stripe_payments` (`event_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `stripe_payments_session_id_unique` ON `stripe_payments` (`session_id`);--> statement-breakpoint
CREATE INDEX `stripe_payment_reader` ON `stripe_payments` (`reader_id`,`seq`);--> statement-breakpoint
CREATE INDEX `stripe_payment_mode` ON `stripe_payments` (`mode`,`seq`);--> statement-breakpoint
CREATE TABLE `stripe_settings` (
	`mode` text PRIMARY KEY NOT NULL,
	`url` text NOT NULL,
	`link_id` text NOT NULL,
	`secret` text NOT NULL,
	`enabled` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `stripe_trials` (
	`seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`reference` text NOT NULL,
	`paid_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `stripe_trials_reference_unique` ON `stripe_trials` (`reference`);