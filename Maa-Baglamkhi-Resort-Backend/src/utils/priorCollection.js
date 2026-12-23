// The bill row is locked by the caller. The mirror and payment rows describe
// the same collection, so never add them together.
async function priorCollection(conn,table,bill) {
  const [legs] = await conn.query(
    "SELECT amount,payment_type,reference_no,booking_id,invoice_id FROM "+table+" WHERE bill_id=? AND status='completed' ORDER BY id FOR UPDATE",[bill.id]);
  const seen = new Set();
  const recorded = legs.filter(p=>{
    if (!p.reference_no?.startsWith("idem:")) return true;
    const key=JSON.stringify([p.payment_type,p.booking_id,p.invoice_id,p.reference_no]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).reduce((sum,p)=>sum+(p.payment_type==="refund"?-1:1)*Math.round(Number(p.amount)*100),0);
  const paid = Math.max(0,recorded,Math.round(Number(bill.paid_amount||0)*100));
  if (paid >= Math.round(Number(bill.total)*100) || (bill.payment_status==="partial" && !paid))
    throw Object.assign(Error("Bill already settled or missing payment history"),{statusCode:409});
  return paid;
}
module.exports = priorCollection;
