const billOverviewFields = `
          COALESCE(NULLIF(TRIM(b.table_number),''),NULLIF(t.table_number,''),b.source_table_number,b.posted_room_number) AS tableNumber,
          COALESCE(NULLIF(TRIM(b.customer_name),''),NULLIF(TRIM(b.customerName),''),
            (SELECT TRIM(CONCAT_WS(' ',g.first_name,g.last_name)) FROM booking_guests g
             WHERE g.booking_id=b.room_booking_id ORDER BY g.id LIMIT 1)) AS customerName,
          b.entity_type AS entityType, b.waiter_name AS waiterName,
          b.payment_method AS paymentMethod, b.service_charge AS serviceCharge,
          b.discount_amount AS discountAmount, b.split_no AS splitNo, b.split_count AS splitCount,
          b.paid_amount,b.posted_to_room,b.folio_entry_id,t.token_code AS tokenCode`;

module.exports = billOverviewFields;
