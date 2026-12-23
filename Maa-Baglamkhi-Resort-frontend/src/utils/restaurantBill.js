export function normalizeBill(row) {
  const first = (...values) => values.map(v => String(v ?? "").trim()).find(Boolean) || "";
  const status = first(row.payment_status, row.invoiceStatus, row.status, "unpaid");
  const posted = Number(row.posted_to_room ?? row.postedToRoom) || row.folio_entry_id || row.folioEntryId;
  const settled = row.paid_at || row.payment_id || row.account_transaction_id ||
    (Number(row.total) > 0 && Number(row.paid_amount ?? row.paidAmount) >= Number(row.total));
  return {
    ...row,
    tableNumber: first(row.tableNumber,row.table_number,row.source_table_number,row.table,row.roomNumber),
    customerName: first(row.customerName,row.customer_name,row.guestName,row.guest_name),
    entityType: first(row.entityType,row.entity_type,"Table"),
    tokenId: row.tokenId ?? row.token_id,
    tokenCode: first(row.tokenCode,row.token_code),
    invoiceStatus: posted ? "Posted To Room" : settled && /^(unpaid|generated|pending)$/i.test(status) ? "Paid" : status,
    paymentMethod: first(row.paymentMethod,row.payment_method),
    waiterName: first(row.waiterName,row.waiter_name),
    serviceCharge: row.serviceCharge ?? row.service_charge ?? 0,
    discountAmount: row.discountAmount ?? row.discount_amount ?? 0,
    splitCount: row.splitCount ?? row.split_count,
    splitNo: row.splitNo ?? row.split_no,
    gst: row.gst ?? row.tax_amount ?? 0,
  };
}

export const closedBill = status => /^(paid|posted to room|refunded|cancelled|canceled|settled)$/i.test(String(status || "").trim());

export function groupBillItems(items) {
  const lines = new Map();
  for (const item of Array.isArray(items) ? items : []) {
    const name = String(item.name || item.item_name || "Menu Item").trim().replace(/\s+/g," ");
    const rate = Number(item.rate ?? item.price ?? 0);
    const qty = Number(item.qty ?? item.quantity ?? 0);
    const key = JSON.stringify([item.menuItemId ?? item.menu_item_id ?? null, name.toLowerCase(), rate, item.variant, item.notes]);
    const existing = lines.get(key);
    if (existing) existing.qty = Number((existing.qty + qty).toFixed(6));
    else lines.set(key, {...item, name, rate, qty});
  }
  return [...lines.values()];
}
