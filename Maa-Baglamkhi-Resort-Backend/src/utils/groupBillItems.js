function groupBillItems(items) {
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
module.exports = groupBillItems;
