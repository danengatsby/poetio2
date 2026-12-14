CREATE TABLE reader_conversion_events (
  id TEXT PRIMARY KEY NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('signup', 'checkout_started', 'checkout_abandoned', 'payment_confirmed', 'payment_refunded')),
  created INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX reader_conversion_events_created_type ON reader_conversion_events (created, type);
--> statement-breakpoint
DELETE FROM reader_codes WHERE purpose='verify';
