// Round decimal magnitudes to paise, with ties away from zero.
exports.round2 = (value) => {
  if (value == null) return 0;
  const n = Number(String(value).replace(/,/g, ""));
  if (!Number.isFinite(n)) return 0;
  const [digits, exponent = 0] = Math.abs(n).toString().split("e");
  const cents = Math.round(Number(digits + "e" + (Number(exponent) + 2)));
  return cents ? Math.sign(n) * cents / 100 : 0;
};
