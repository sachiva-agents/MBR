const db = require("../config/db");


exports.listNotifications = async (req, res) => {
  try {
    const userId = req.user?.id || 0;
    const role = String(req.user?.role || "").toLowerCase();
    const visibleRoles = role === "chef" ? ["chef", "kitchen"] : [role];
    const isAdmin = role === "admin";

    let rows;
    if (isAdmin) {
      [rows] = await db.query(`SELECT * FROM notifications ORDER BY created_at DESC LIMIT 200`);
    } else {
      // HAG-31 BUG-A: admin broadcasts store user_role='all' (user_id NULL).
      // Without the 'all' term, the row matches no non-admin query and every
      // non-admin role's bell stays empty.
      [rows] = await db.query(
        `SELECT * FROM notifications WHERE user_id = ? OR (user_id IS NULL AND (user_role IN (?) OR user_role = 'all')) ORDER BY created_at DESC LIMIT 200`,
        [userId, visibleRoles]
      );
    }
    res.json(rows);
  } catch (error) {
    res.status(500).json({ message: "Failed to fetch notifications", error: error.message });
  }
};

exports.markAsRead = async (req, res) => {
  try {
    const userId = req.user?.id || 0;
    const role = String(req.user?.role || "").toLowerCase();
    const isAdmin = role === "admin";
    const visibleRoles = role === "chef" ? ["chef", "kitchen"] : [role];

    if (isAdmin) {
      await db.query("UPDATE notifications SET is_read = 1, read_at = NOW() WHERE id = ?", [req.params.id]);
    } else {
      // HAG-31 BUG-A: 'all' broadcasts are markable by every non-admin role too.
      await db.query(
        "UPDATE notifications SET is_read = 1, read_at = NOW() WHERE id = ? AND (user_id = ? OR (user_id IS NULL AND (user_role IN (?) OR user_role = 'all')))",
        [req.params.id, userId, visibleRoles]
      );
    }
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ message: "Failed to mark as read", error: error.message });
  }
};

exports.markAllAsRead = async (req, res) => {
  try {
    const userId = req.user?.id || 0;
    const role = String(req.user?.role || "").toLowerCase();
    const isAdmin = role === "admin";
    const visibleRoles = role === "chef" ? ["chef", "kitchen"] : [role];

    if (isAdmin) {
      await db.query("UPDATE notifications SET is_read = 1, read_at = NOW() WHERE is_read = 0");
    } else {
      // HAG-31 BUG-A: 'all' broadcasts are markable by every non-admin role too.
      await db.query(
        "UPDATE notifications SET is_read = 1, read_at = NOW() WHERE is_read = 0 AND (user_id = ? OR (user_id IS NULL AND (user_role IN (?) OR user_role = 'all')))",
        [userId, visibleRoles]
      );
    }
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ message: "Failed to mark all as read", error: error.message });
  }
};

/**
 * Internal insert — takes a plain payload, returns the inserted id.
 * Used by controllers that emit domain notifications (e.g. a new kitchen
 * order) without going through HTTP.
 */
const insertNotification = async (payload) => {
  const [result] = await db.query(
    `INSERT INTO notifications (user_id, user_role, type, title, message, data) VALUES (?, ?, ?, ?, ?, ?)`,
    [
      payload.user_id || null,
      payload.user_role || null,
      payload.type || "general",
      payload.title || "",
      payload.message || "",
      payload.data ? JSON.stringify(payload.data) : null,
    ]
  );
  return result.insertId;
};

exports.createNotification = async (req, res) => {
  try {
    const id = await insertNotification(req.body || {});
    res.json({ success: true, id });
  } catch (error) {
    res.status(500).json({ message: "Failed to create notification", error: error.message });
  }
};

// Internal API: called with a data object, not (req, res).
// Callers wrap this in their own try/catch — it must throw, never respond.
exports._createNotification = insertNotification;

exports.deleteNotification = async (req, res) => {
  try {
    const manage = ["admin","manager"].includes(req.user.role);
    const [deleted] = await db.query(
      "DELETE FROM notifications WHERE id = ?" + (manage ? "" : " AND user_id = ?"),
      manage ? [req.params.id] : [req.params.id, req.user.id]
    );
    if (!deleted.affectedRows) return res.status(404).json({message:"Notification not found"});
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ message: "Failed to delete", error: error.message });
  }
};
