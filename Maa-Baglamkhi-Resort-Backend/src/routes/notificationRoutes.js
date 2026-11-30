const express = require("express");
const router = express.Router();
const {
  listNotifications,
  markAsRead,
  markAllAsRead,
  createNotification,
  deleteNotification,
} = require("../controller/notificationController");
const { ensureSchema: ensureNotificationSchema } = require("../models/NotificationsModel");
const authMiddleware = require("../middleware/authMiddleware");
const roleMiddleware = require("../middleware/roleMiddleware");

router.use(authMiddleware);

// Ensure the table exists before handling a request (lazy DDL).
// ensureSchema() takes no arguments, so it cannot be used as bare middleware —
// that form never calls next() and the request hangs forever.
let notificationSchemaReady = null;
router.use((req, res, next) => {
  if (!notificationSchemaReady) {
    notificationSchemaReady = ensureNotificationSchema().catch((err) => {
      notificationSchemaReady = null;
      throw err;
    });
  }
  notificationSchemaReady.then(() => next(), next);
});

// HAG-29 FIX-5: personal inbox — reads stay authMiddleware-only, which is
// intentional: listNotifications/marking-read self-filter to the requesting
// user unless they are admin (NotificationModel isAdmin pattern), so a user
// can only see or read their own/their-role notifications.
router.get("/", listNotifications);
router.post("/:id/read", markAsRead);
router.post("/mark-all-read", markAllAsRead);

// Creating (a broadcast target) and deleting a notification is a
// management operation.
router.post("/", roleMiddleware(["admin", "manager"]), createNotification);
router.delete("/:id", roleMiddleware(["admin", "manager"]), deleteNotification);

module.exports = router;
