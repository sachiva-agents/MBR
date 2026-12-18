// routes/kitchenRoutes.js
// Kitchen order reads, status updates, cancellations and deletes.
const express = require("express");
const router = express.Router();
const authMiddleware = require("../middleware/authMiddleware");
const roleMiddleware = require("../middleware/roleMiddleware");
const kitchenController = require("../controller/kitchenController");

const kitchenRoles = ["admin", "manager", "kitchen", "chef", "waiter"];
router.use(authMiddleware);
// Front desk may send a ticket, but cannot administer the kitchen queue.
router.post("/order", roleMiddleware([...kitchenRoles, "reception"]), kitchenController.createOrder);
router.use(roleMiddleware(kitchenRoles));
router.get("/",                 kitchenController.getOrders);
router.get("/orders",           kitchenController.getOrders);
router.put("/orders/:id",       kitchenController.updateOrderStatus);
router.put("/orders/:id/save",  kitchenController.saveOrder);
router.put("/orders/:id/cancel",kitchenController.cancelOrder);
router.delete("/orders/:id",    kitchenController.removeOrder);

module.exports = router;
