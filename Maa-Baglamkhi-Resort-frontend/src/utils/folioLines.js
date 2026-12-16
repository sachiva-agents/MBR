// The ledger stores unsigned amounts. Payments belong in settlements, not charges.
export function billableFolioLines(entries) {
  return entries.flatMap(entry => {
    const type = String(entry.entry_type || "").trim().toLowerCase().replace(/[ _-]+/g, "_");
    if (!["room_charge", "extra_charge", "adjustment", "discount"].includes(type)) return [];
    const magnitude = Math.abs(Number(entry.amount) || 0);
    const discount = type === "discount";
    return [{
      ...entry,
      date: entry.entry_date || entry.date,
      amount: discount ? -magnitude : magnitude,
      description: discount ? "Discount - " + (entry.description || entry.category || "Folio") : entry.description,
    }];
  });
}
