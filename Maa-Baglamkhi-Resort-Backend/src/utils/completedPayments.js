// Amount and bill alone cannot identify a retry: equal instalments are valid.
// Keep the first completed row for each explicit request identity and scope.
module.exports = `(SELECT p0.* FROM payments p0
 WHERE p0.status='completed' AND (
   p0.reference_no IS NULL OR p0.reference_no NOT LIKE 'idem:%' OR
   p0.id IN (SELECT MIN(id) FROM payments
     WHERE status='completed' AND reference_no LIKE 'idem:%'
     GROUP BY reference_no, payment_type, booking_id, banquet_booking_id, bill_id, invoice_id)))`;
