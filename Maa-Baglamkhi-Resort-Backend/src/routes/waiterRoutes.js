const express = require("express");
const router  = express.Router();
const authMiddleware = require("../middleware/authMiddleware");
const roleMiddleware = require("../middleware/roleMiddleware");
const waiterController = require("../controller/waiterController");

// Ready orders, pickup and served updates, live board, pickup-lock release.
router.use(authMiddleware);

// HAG-29 FIX-3: waiter-operations board. Front desk + service staff read it;
// state changes (pickup/served/release-lock) are operational, not financial.
// The controller self-scopes waiter actors to orders they own
// (getReadyOrders filters by waiter name; pickupOrder refuses other waiters'
// locks; markServed respects the actor), so the role set is the outer gate.
router.use(roleMiddleware(["admin", "manager", "reception", "waiter", "kitchen"]));

// GET /api/waiter/orders/ready — list of orders ready for pickup
router.get("/orders/ready", waiterController.getReadyOrders);

// PATCH /api/waiter/orders/:id/pickup — atomic pickup (409 if already taken)
router.patch("/orders/:id/pickup", waiterController.pickupOrder);

// PATCH /api/waiter/orders/:id/served — mark picked-up order as served
router.patch("/orders/:id/served", waiterController.markServed);

// GET /api/waiter/live-board — all active orders with ownership flag
router.get("/live-board", waiterController.getLiveBoard);

// POST /api/waiter/release-lock — release a pickup lock on a kitchen order
router.post("/release-lock", waiterController.releaseLock);

module.exports = router;
