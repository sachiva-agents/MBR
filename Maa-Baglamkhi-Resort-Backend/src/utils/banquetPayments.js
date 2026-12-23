// The booking row is locked by the caller. The payment history records changes
// to cumulative receipts and refunds. Reopening and saving unchanged totals is free.
async function recordBanquetPayments(conn,id,before,after,userId) {
  const received = Math.round(after.advance*100)-Math.round(Number(before?.advance||0)*100);
  const refunded = Math.round(after.refundAmount*100)-Math.round(Number(before?.refund_amount||0)*100);
  if (received<0 || refunded<0) throw Error("Cumulative amounts cannot decrease");
  if (!received && !refunded) return;
  const label = String(after.paymentMode || before?.payment_mode || "").trim();
  const mode = !label || label.toLowerCase()==="pending" ? "Unspecified" : label;
  const code = mode.toLowerCase().replace(/[^a-z0-9]+/g,"_").slice(0,30);
  let [[method]]=await conn.query("SELECT id FROM payment_methods WHERE name=? LIMIT 1",[mode]);
  if (!method) {
    await conn.query("INSERT INTO payment_methods(name,code,is_active) VALUES(?,?,1) ON DUPLICATE KEY UPDATE id=id",[mode,code]);
    [[method]]=await conn.query("SELECT id FROM payment_methods WHERE name=? OR code=? LIMIT 1 FOR UPDATE",[mode,code]);
  }
  for (const [type,cents,total] of [["advance",received,after.advance],["refund",refunded,after.refundAmount]]) {
    if (!cents) continue;
    await conn.query(`INSERT INTO payments
      (banquet_booking_id,amount,payment_type,payment_method_id,reference_no,status,received_by,transaction_details)
      VALUES (?,?,?,?,?,'completed',?,?)`,
      [id,cents/100,type,method.id,"idem:banquet:"+id+":"+type+":"+Math.round(total*100),userId||null,
       "Banquet #"+id+" "+type+(after.paymentReferenceNo?" "+after.paymentReferenceNo:"")]);
  }
}
module.exports=recordBanquetPayments;
