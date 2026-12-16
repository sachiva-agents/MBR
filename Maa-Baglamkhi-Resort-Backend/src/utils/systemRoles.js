const SYSTEM_ROLES = [
  ["admin", "Administrator"],
  ["manager", "Manager"],
  ["reception", "Reception"],
  ["accounts", "Accounts"],
  ["housekeeping", "Housekeeping"],
  ["waiter", "Waiter"],
  ["kitchen", "Kitchen"],
  ["cleaner", "Cleaner"],
  ["chef", "Chef"],
  ["staff", "Staff"],
];


const aliases = { receptionist:"reception", front_desk:"reception", frontdesk:"reception",
  accountant:"accounts", accounting:"accounts", housekeeper:"housekeeping", server:"waiter" };
function normalizeRoleName(raw) {
  const key = String(raw ?? "").trim().toLowerCase();
  return Object.hasOwn(aliases, key) ? aliases[key] : key;
}
async function resolveRoleId(raw, db = require("../config/db")) {
  const key = normalizeRoleName(raw);
  const [rows] = await db.query(/^\d+$/.test(key)
    ? "SELECT id FROM roles WHERE id=?"
    : "SELECT id FROM roles WHERE LOWER(name)=?", [key]);
  return rows[0]?.id ?? null;
}
module.exports = { SYSTEM_ROLES, normalizeRoleName, resolveRoleId };
