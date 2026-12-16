export function isClean(status) {
  const key = String(status || "").trim().toLowerCase().replace(/[_\s]+/g, " ");
  return key === "clean" || key === "vacant clean";
}
