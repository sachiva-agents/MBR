// Amount and bill alone cannot identify a retry: equal instalments are valid.
// Keep the first completed row for each explicit request identity and scope.
module.exports = `(SELECT p0.* FROM payments p0
 WHERE p0.status='completed' AND (
   p0.reference_no IS NULL OR p0.reference_no NOT LIKE 'idem:%' OR
   NOT EXISTS (SELECT 1 FROM payments prev
     WHERE prev.reference_no=p0.reference_no AND prev.status='completed'
       AND prev.payment_type=p0.payment_type AND prev.booking_id <=> p0.booking_id
       AND prev.bill_id <=> p0.bill_id AND prev.invoice_id <=> p0.invoice_id
       AND prev.id<p0.id)))`;
