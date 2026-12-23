const jwt = require("jsonwebtoken");
const db = require("../config/db");
const {getJwtSecret} = require("../config/security");
const {SYSTEM_ROLES, normalizeRoleName} = require("../utils/systemRoles");

const modules = {
  hotel:"bookings", booking:"bookings", token:"restaurant", chef:"kitchen",
  report:"reports", "reports-suite":"reports", invoice:"invoices", payment:"payments",
  employees:"users", employee:"users", notification:"notifications",
};
const managed = new Set(["bookings","restaurant","kitchen","housekeeping","inventory","accounts",
  "reports","invoices","payments","dashboard","users","attendance","settings","zk","backups"]);

function checkAccess(req, user, grants) {
  const resource = req.baseUrl.split("/")[2];
  const mod = modules[resource] || resource;
  const path = req.path;
  const read = ["GET","HEAD"].includes(req.method);
  if (resource === "settings" && read && path === "/resort-profile") return true;
  if (mod === "attendance" && /^\/(me|mark-own)(\/|$)/.test(path)) return true;
  if (resource === "users" && (/^\/me(\/|$)/.test(path) || path === "/change-password")) return true;
  if (user.role === "admin") return true;
  if (mod === "attendance" && !["manager","accounts"].includes(user.role)) return false;
  if (mod === "bookings" && !user.custom && !["manager","reception","accounts"].includes(user.role)) {
    // Housekeeping needs maintenance dates to plan room cleaning.
    if (read && user.role === "housekeeping" && /^\/room-blocks?\/?$/.test(path)) {
      return !user.configured || grants.includes("bookings.read") || grants.includes("bookings.manage");
    }
    if (!read || !["/all-bookings","/rooms","/room-categories"].includes(path)) return false;
  }
  if (["staff","cleaner"].includes(user.role) && !user.configured)
    return ["auth","assignments","notifications"].includes(mod);
  if (!managed.has(mod)) return !user.custom || ["auth","notifications"].includes(mod);
  if (mod === "notifications" && read) return true;
  if (!user.configured) {

    return true;
  }
  const action = read ? "read" : req.method === "DELETE" ? "delete" : req.method === "POST" ? "create" : "update";
  const has = key => grants.includes(mod + "." + key);
  // Service staff submit a kitchen ticket as the last step of restaurant order creation.
  if (["waiter", "reception"].includes(user.role) && resource === "kitchen" && req.method === "POST" && path === "/order") {
    return grants.includes("restaurant.create") || grants.includes("restaurant.manage");
  }
  const permitted = has("manage") || has(action) ||
    (mod === "accounts" && /^\/(transactions|income|expense)(\/|$)/.test(path) && has("transactions." + action));
  if (permitted && user.custom && !["users","settings","attendance","zk","backups"].includes(mod)) {
    req.customGrant = true;
  }
  return permitted;
}

module.exports = async function authMiddleware(req,res,next) {
  if (req.sessionChecked) return next();
  const token = req.headers.authorization?.match(/^Bearer (.+)$/i)?.[1] || req.cookies?.token;
  let claims;
  try { claims = jwt.verify(token,getJwtSecret()); }
  catch { return res.status(401).json({message:"Please sign in again"}); }
  try {
    const [rows] = await db.query(
      `SELECT u.id,u.name,u.email,u.role_id,u.session_version,r.name AS role,r.permissions_configured,
       GROUP_CONCAT(CONCAT(p.module,'.',p.action)) AS grants_list
       FROM users u JOIN roles r ON r.id=u.role_id
       LEFT JOIN role_permissions rp ON rp.role_id=r.id LEFT JOIN permissions p ON p.id=rp.permission_id
       WHERE u.id=? AND u.status='active' GROUP BY u.id,u.name,u.email,u.role_id,u.session_version,r.name,r.permissions_configured`,
      [claims.id]);
    const row = rows[0];
    if (!row || Number(claims.version ?? 0) !== Number(row.session_version) || row.role !== claims.role || (claims.roleId && Number(row.role_id)!==Number(claims.roleId)))
      return res.status(401).json({message:"Account changed. Sign in again."});
    const role = normalizeRoleName(row.role);
    const custom = !SYSTEM_ROLES.some(([name]) => name === role);
    const permissions = row.grants_list?.split(",") || [];
    req.user = {id:row.id,name:row.name,email:row.email,role,roleId:row.role_id,
      custom, configured: custom || !!row.permissions_configured, permissions};
    if (!checkAccess(req,req.user,permissions)) return res.status(403).json({message:"Access denied"});
    req.sessionChecked = true;
    return next();
  } catch (error) {
    console.error("Session lookup failed", error.code);
    return res.status(503).json({message:"Unable to verify session"});
  }
};

// Export the pure decision for automated permission-branch verification.
module.exports.checkAccess = checkAccess;
