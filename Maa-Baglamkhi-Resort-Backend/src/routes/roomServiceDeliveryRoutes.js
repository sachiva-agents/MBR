const express = require("express");
const router = express.Router();
const db = require("../config/db");
const authMiddleware = require("../middleware/authMiddleware");
const roleMiddleware = require("../middleware/roleMiddleware");

// HAG-29 FIX-4: room-service delivery board. Front desk + service staff run the
// queue (assign, delivered, reads); the inline handlers cannot self-scope, so
// the role list is the authorization boundary. cancel is a cancellation of an
// order the guest may have paid for — restrict it to management.
const SERVICE_ROLES = ["admin", "manager", "reception", "waiter", "kitchen"];
const CANCEL_ROLES = ["admin", "manager"];
router.use(authMiddleware, roleMiddleware(SERVICE_ROLES));

// Assign waiter to room service order
router.post("/assign-waiter", async (req, res) => {
  const { roomNumber, waiterName, kitchenOrderId, orderId } = req.body || {};
  if (!roomNumber || !String(waiterName || "").trim()) {
    return res.status(400).json({ message: "Room and waiter required" });
  }
  const eta = Number(req.body.deliveryEtaMinutes ?? 15);
  if (!Number.isInteger(eta) || eta < 1 || eta > 1440) {
    return res.status(400).json({ message: "Invalid delivery estimate" });
  }
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    let assignmentId;
    if (kitchenOrderId) {
      // token_id is the kitchen reference used by the cancellation log.
      const [[order]] = await conn.query(
        "SELECT id FROM kitchen_orders WHERE id=? AND table_number=? AND entity_type='Room' AND status='Ready' AND COALESCE(token_status,'Active')!='Closed' FOR UPDATE",
        [kitchenOrderId, roomNumber]
      );
      if (!order) {
        await conn.rollback();
        return res.status(409).json({ message: "Room order is no longer ready" });
      }
      const [[existing]] = await conn.query(
        "SELECT id FROM room_service_orders WHERE token_id=? AND status IN ('assigned','delivered') FOR UPDATE",
        [order.id]
      );
      if (existing) {
        await conn.rollback();
        return res.status(409).json({ message: "This order was already assigned" });
      }
      const [result] = await conn.query(
        "INSERT INTO room_service_orders (room_number,token_id,waiter_name,status,delivery_eta_minutes) VALUES (?,?,?,'assigned',?)",
        [roomNumber,order.id,waiterName,eta]
      );
      assignmentId = result.insertId;
    } else {
      const [[pending]] = await conn.query(
        "SELECT id FROM room_service_orders WHERE room_number=? AND status IN ('pending','ready') AND (? IS NULL OR id=?) ORDER BY id LIMIT 1 FOR UPDATE",
        [roomNumber,orderId ?? null,orderId ?? null]
      );
      if (!pending) {
        await conn.rollback();
        return res.status(404).json({ message: "No pending order found for this room" });
      }
      assignmentId = pending.id;
      await conn.query("UPDATE room_service_orders SET waiter_name=?, delivery_eta_minutes=?, status='assigned' WHERE id=?", [waiterName,eta,assignmentId]);
    }
    await conn.commit();
    global.io?.emit("room-service-waiter-assigned", { kitchenOrderId, assignmentId });
    res.json({ message: "Waiter assigned", roomNumber, waiterName, assignmentId });
  } catch (err) {
    await conn.rollback();
    res.status(500).json({ message: "Failed to assign waiter", error: err.message });
  } finally {
    conn.release();
  }
});

// Get waiter's delivery queue
router.get("/waiter-queue", async (req, res) => {
  try {
    const { waiterName } = req.query;
    if (!waiterName) {
      return res.status(400).json({ message: "waiterName query param required" });
    }
    const [rows] = await db.query(
      `SELECT d.*, d.id AS assignment_id, k.items FROM room_service_orders d LEFT JOIN kitchen_orders k ON k.id=d.token_id WHERE d.waiter_name = ? AND d.status = 'assigned' ORDER BY d.created_at ASC`,
      [waiterName]
    );
    for (const row of rows) {
      try {
        if (typeof row.items === "string") row.items = JSON.parse(row.items);
      } catch { row.items = []; }
      row.items = (Array.isArray(row.items) ? row.items : []).map(item => ({
        ...item, qty: item.qty ?? item.quantity ?? 1
      }));
    }
    res.json(rows);
  } catch (err) {
    res.status(500).json({ message: "Failed to fetch queue", error: err.message });
  }
});

// Mark order as delivered
router.post("/mark-delivered/:assignmentId", async (req, res) => {
  try {
    const { assignmentId } = req.params;
    const [result] = await db.query(
      `UPDATE room_service_orders d LEFT JOIN kitchen_orders k ON k.id=d.token_id AND k.entity_type='Room' SET d.status='delivered', k.status='Served', k.served_at=NOW() WHERE d.id=? AND d.status='assigned' AND (d.token_id IS NULL OR k.status='Ready')`,
      [assignmentId]
    );
    if (!result.affectedRows) {
      return res.status(404).json({ message: "Assignment not found" });
    }
    res.json({ message: "Order marked as delivered" });
  } catch (err) {
    res.status(500).json({ message: "Failed to mark delivered", error: err.message });
  }
});

// Cancel room service delivery — management only (cannot self-scope inline)
router.post("/cancel", roleMiddleware(CANCEL_ROLES), async (req, res) => {
  try {
    const { roomNumber, reason } = req.body || {};
    if (!roomNumber) {
      return res.status(400).json({ message: "roomNumber required" });
    }
    const [result] = await db.query(
      `UPDATE room_service_orders SET status = 'cancelled' WHERE room_number = ? AND status IN ('pending', 'assigned') LIMIT 1`,
      [roomNumber]
    );
    if (!result.affectedRows) {
      return res.status(404).json({ message: "No pending/assigned order found" });
    }
    res.json({ message: "Room service order cancelled", roomNumber });
  } catch (err) {
    res.status(500).json({ message: "Failed to cancel order", error: err.message });
  }
});

// Get ready room orders
router.get("/ready-room-orders", async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT * FROM room_service_orders WHERE status = 'ready' ORDER BY created_at ASC`
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ message: "Failed to fetch ready orders", error: err.message });
  }
});

// Get cancellation log for a kitchen order
router.get("/cancellation-log/:kitchenOrderId", async (req, res) => {
  try {
    const { kitchenOrderId } = req.params;
    const [rows] = await db.query(
      `SELECT * FROM room_service_orders WHERE token_id = ? AND status = 'cancelled' ORDER BY created_at DESC`,
      [kitchenOrderId]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ message: "Failed to fetch cancellation log", error: err.message });
  }
});

module.exports = router;
