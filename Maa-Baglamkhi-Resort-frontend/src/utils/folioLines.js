// The ledger stores unsigned amounts. Payments belong in settlements, not charges.
export function billableFolioLines(entries) {
  return entries.flatMap(entry => {
    const type = String(entry.entry_type || "").trim().toLowerCase().replace(/[ _-]+/g, "_");
    if (!["room_charge", "extra_charge", "adjustment", "discount", "refund"].includes(type)) return [];
    const magnitude = Math.abs(Number(entry.amount) || 0);
    const deduction = type === "discount" || type === "refund";
    return [{
      ...entry,
      date: entry.entry_date || entry.date,
      amount: deduction ? -magnitude : magnitude,
      description: deduction ? (type === "refund" ? "Refund - " : "Discount - ") + (entry.description || entry.category || "Folio") : entry.description,
    }];
  });
}
