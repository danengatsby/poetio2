ALTER TABLE book_shop ADD COLUMN sale_disabled integer NOT NULL DEFAULT 0
  CONSTRAINT book_shop_sale_disabled CHECK (sale_disabled IN (0, 1));
--> statement-breakpoint
-- Preserve the existing pause for the previously excluded edition, including untracked stock.
INSERT INTO book_shop (book_id, sale_disabled)
SELECT id, 1 FROM books WHERE id = 'e635bba8-f10d-4103-b009-49ff508196c5'
ON CONFLICT(book_id) DO UPDATE SET sale_disabled = excluded.sale_disabled;
