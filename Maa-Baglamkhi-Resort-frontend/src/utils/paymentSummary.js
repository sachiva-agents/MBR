export function paymentSummary(rows, period, mode, search, normalizeMode) {
  let gross = 0, refunds = 0, completed = 0;
  const history = [];
  for (const row of rows) {
    const date = String(row.date || row.created_at || "").slice(0, 10);
    if ((period.from && date < period.from) || (period.to && date > period.to)) continue;
    const method = normalizeMode(row.payment_mode);
    if (mode !== "all" && method !== mode) continue;
    const source = row.bill_id ? "Bill #" + row.bill_id :
      row.banquet_booking_id ? "Banquet #" + row.banquet_booking_id :
      row.booking_id ? "Booking #" + row.booking_id :
      row.invoice_id ? "Invoice #" + row.invoice_id : "Standalone";
    const status = String(row.status || "").trim().toLowerCase();
    const refund = String(row.payment_type).toLowerCase() === "refund" || Number(row.signed_amount) < 0;
    const amount = Math.round(Math.abs(Number(row.amount) || 0) * 100);
    if (search && ![row.reference, row.reference_no, row.guest_name, row.mobile, row.booking_code,
      row.amount, source, method, date, status, row.payment_type].join(" ").toLowerCase().includes(search)) continue;
    history.push({...row, source, payment_mode: method, status, amount: (refund ? -amount : amount) / 100});
    if (status !== "completed") continue;
    completed++;
    if (refund) refunds += amount;
    else gross += amount;
  }
  return { history, completed, gross: gross / 100, refunds: refunds / 100, net: (gross - refunds) / 100 };
}
