CREATE INDEX stripe_payment_intent ON stripe_payments(intent);
--> statement-breakpoint
CREATE TABLE stripe_refunds (
  id text PRIMARY KEY NOT NULL,
  intent text NOT NULL,
  amount integer NOT NULL CONSTRAINT stripe_refund_amount CHECK (amount BETWEEN 1 AND 5000),
  status text NOT NULL CONSTRAINT stripe_refund_status CHECK (status IN ('pending','requires_action','succeeded','failed','canceled'))
);
--> statement-breakpoint
CREATE INDEX stripe_refunds_intent ON stripe_refunds(intent);
--> statement-breakpoint
ALTER TABLE reader_refunds ADD legacy_amount integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE reader_refunds ADD revoked_at integer;
--> statement-breakpoint
UPDATE reader_refunds SET legacy_amount = amount;
