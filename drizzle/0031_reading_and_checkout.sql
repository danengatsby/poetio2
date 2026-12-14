CREATE TABLE `checkout_counts` (
	`seq` integer PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`confirmed` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_checkout_time` ON `checkout_counts` (`created_at`);--> statement-breakpoint
CREATE TABLE `reading_events` (
	`id` integer PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`session_id` text NOT NULL,
	`kind` text NOT NULL,
	`item` text NOT NULL,
	`language` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_reading_time` ON `reading_events` (`created_at`);--> statement-breakpoint
CREATE INDEX `idx_reading_session` ON `reading_events` (`session_id`,`created_at`);--> statement-breakpoint
ALTER TABLE `order_requests` ADD `resend_at` integer;
--> statement-breakpoint
CREATE TRIGGER checkout_requested AFTER INSERT ON order_requests BEGIN
  INSERT INTO checkout_counts(seq, created_at, confirmed) VALUES(NEW.seq, NEW.created_at, NEW.order_id IS NOT NULL);
END;
--> statement-breakpoint
-- Link the request and record the conversion in the same transaction as the stock and order.
CREATE TRIGGER checkout_placed AFTER INSERT ON orders WHEN NEW.attempt_key IS NOT NULL BEGIN
  UPDATE checkout_counts SET confirmed=1 WHERE seq IN (
    SELECT seq FROM order_requests WHERE attempt_key=NEW.attempt_key AND request_hash=NEW.request_hash
  );
  UPDATE order_requests SET order_id=NEW.id, payload='{}'
    WHERE attempt_key=NEW.attempt_key AND request_hash=NEW.request_hash;
END;
