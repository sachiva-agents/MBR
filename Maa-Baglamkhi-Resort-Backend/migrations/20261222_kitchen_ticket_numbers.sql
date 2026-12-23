-- MariaDB. Review duplicate numbers before applying the index.
-- Existing duplicates cause the ALTER to fail without rewriting ticket history.
SELECT kot_no, COUNT(*) AS occurrences FROM kitchen_orders
WHERE kot_no IS NOT NULL GROUP BY kot_no HAVING COUNT(*) > 1;

ALTER TABLE kitchen_orders ADD UNIQUE INDEX IF NOT EXISTS uq_kitchen_ticket_number (kot_no);
