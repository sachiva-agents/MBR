const completedPayments = require("../utils/completedPayments");
// Keep arithmetic in DECIMAL. Legacy bookings may only have an advance rollup.
const folioNet = id => `COALESCE((SELECT SUM(CASE
  WHEN f.entry_type IN ('Discount','Refund','Payment') THEN -f.amount
  ELSE f.amount END) FROM hotel_folio_entries f WHERE f.booking_id=${id}),0)`;
const due = table => `GREATEST(${table}.total_amount - COALESCE(${table}.discount_amount,0)
  + ${folioNet(table+".id")} - COALESCE((SELECT SUM(CASE WHEN p.payment_type='refund'
    THEN -p.amount ELSE p.amount END) FROM ${completedPayments} p
    WHERE p.booking_id=${table}.id AND p.status='completed'),${table}.advance_amount,0),0)`;
const balance = due("bookings");
const refresh = (conn,id) => conn.query(
  `UPDATE bookings SET balance_amount=${balance} WHERE id=?`,[id]);
module.exports = { due, balance, refresh, folioNet };
