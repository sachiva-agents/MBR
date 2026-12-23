const pool = require("../config/db");

// Both HTML and PDF generation use the same booking lock and number allocation.
module.exports = async function withInvoice(bookingId, base, save) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[booking]] = await conn.query("SELECT id FROM bookings WHERE id=? FOR UPDATE",[bookingId]);
    if (!booking) throw new Error("Booking not found");
    const [[current]] = await conn.query(
      `SELECT * FROM invoices WHERE booking_id=? OR
       (booking_id IS NULL AND banquet_booking_id IS NULL AND customer_id=?)
       ORDER BY booking_id IS NULL, updated_at DESC, id DESC LIMIT 1 FOR UPDATE`,[bookingId,bookingId]);
    let number = current?.invoice_no || base;
    for (let suffix=2; !current?.invoice_no; suffix++) {
      const [taken] = await conn.query("SELECT id FROM invoices WHERE invoice_no=? LIMIT 1",[number]);
      if (!taken.length) break;
      number = base + "-" + suffix;
    }
    const result = await save(conn,current,number);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
};
