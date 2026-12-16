const {normalizeRoleName} = require("../utils/systemRoles");
function normalizeRole(raw) {
  const role = normalizeRoleName(raw);
  return role === "chef" ? "kitchen" : role;
}

function roleMiddleware(roles) {
  const allowed = (roles || []).map(normalizeRole);

  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        message: "User not authenticated",
      });
    }

    const normalized = normalizeRole(req.user.role);

    if (!allowed.includes(normalized) && !(req.customGrant && allowed.some(role => role !== "admin"))) {
      return res.status(403).json({
        message: "Access denied",
      });
    }

    next();
  };
}

module.exports = roleMiddleware;
module.exports.normalizeRole = normalizeRole;
