const express = require("express");
const router = express.Router();
const authMiddleware = require("../middleware/authMiddleware");
const roleMiddleware = require("../middleware/roleMiddleware");
const { tokenRateLimiter } = require("../config/security");

const controller = require("../controller/tokenController");

// Token creation, items and closes.
// HAG-17: rate-limit external clients on the token write surface; exempted
// for local (dev/test) traffic so suites and localhost UI are unaffected.
router.use(authMiddleware);
router.use(tokenRateLimiter);

// HAG-29 FIX-2: tokens are the restaurant table-ordering feature. Front desk
// (reception) + service staff (waiter) + kitchen + management operate them.
// close-token is a financial settlement: the controller self-scopes waiters to
// their OWN token but NOT kitchen (kitchen is not a waiter actor, so it could
// close any table's token), so close is tightened to exclude kitchen.
const SERVICE_ROLES = ["admin", "manager", "reception", "waiter", "kitchen"];
const CLOSE_ROLES = ["admin", "manager", "reception", "waiter"];
router.use(roleMiddleware(SERVICE_ROLES));

const assignment = require("../controller/tableAssignmentController");
router.get("/waiters", assignment.list);
router.post("/table-order", assignment.submit);
router.post("/:id/assign", assignment.assign);

router.post("/create", controller.createToken);
router.get("/table/:table", controller.getTokenByTable);

router.post("/item", controller.addItem);
router.get("/items/:tokenId", controller.getItems);

router.put("/item", controller.updateItem);
router.delete("/item/:id", controller.deleteItem);
router.put("/close/:table", roleMiddleware(CLOSE_ROLES), controller.closeTokenByTable);

module.exports = router;
