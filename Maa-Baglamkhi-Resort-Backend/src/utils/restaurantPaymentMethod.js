const normalizePaymentMethod = (value) => {
  const allowed = new Set(["cash", "card", "upi", "wallet", "net_banking", "credit", "other"]);
  const aliases = {
    upi: "upi",
    "net banking": "net_banking",
    netbanking: "net_banking",
    netbank: "net_banking",
    "online banking": "net_banking",
    online: "net_banking",
    "card payment": "card",
    "credit card": "card",
    "debit card": "card",
    emi: "card",
    swish: "other",
  };
  const s = String(value || "").toLowerCase().trim();
  if (!s) return null;
  return allowed.has(aliases[s] || s) ? (aliases[s] || s) : "other";
};

module.exports = normalizePaymentMethod;
