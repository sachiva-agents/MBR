/**
 * backupRoutes.js
 *
 * Admin Backup & Restore endpoints. Only administrators may read settings,
 * write settings, run, list and restore.
 */

const express = require("express");
const router = express.Router();
const backupController = require("../controller/backupController");
const authMiddleware = require("../middleware/authMiddleware");
const roleMiddleware = require("../middleware/roleMiddleware");

router.get("/settings", authMiddleware, roleMiddleware(["admin"]), backupController.getSettings);

router.put("/settings", authMiddleware, roleMiddleware(["admin"]), backupController.updateSettings);

router.post("/run", authMiddleware, roleMiddleware(["admin"]), backupController.runNow);

router.get("/list", authMiddleware, roleMiddleware(["admin"]), backupController.list);

router.post("/restore", authMiddleware, roleMiddleware(["admin"]), backupController.restore);

module.exports = router;
