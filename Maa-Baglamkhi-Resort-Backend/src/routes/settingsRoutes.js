/**
 * settingsRoutes.js
 *
 * Admin-only settings endpoints. Any authenticated user can READ,
 * but only admin role can WRITE.
 */

const express = require("express");
const router = express.Router();
const settingsController = require("../controller/settingsController");
const authMiddleware = require("../middleware/authMiddleware");
const roleMiddleware = require("../middleware/roleMiddleware");

const profiles = require("../models/ResortProfilesModel");

// The sign-in screen only needs the public display name.
router.get("/branding", async (_req, res) => {
  try {
    res.set("Cache-Control", "no-store").json({ name: await profiles.displayName() });
  } catch {
    res.status(500).json({ message: "Could not load the resort name." });
  }
});

router.get("/resort-profile", authMiddleware, async (_req, res) => {
  try {
    res.set("Cache-Control", "no-store").json(await profiles.invoiceProfile() || {});
  } catch {
    res.status(500).json({ message: "Could not load resort details." });
  }
});

router.put("/resort-profile", authMiddleware, roleMiddleware(["admin"]), async (req, res) => {
  const limits = { name: 191, address: 255, district: 255, phone: 30, email: 191, website: 255, gstin: 15 };
  const profile = {};
  for (const [field, limit] of Object.entries(limits)) {
    const value = req.body?.[field];
    if (typeof value !== "string" || !value.trim() || value.trim().length > limit) {
      return res.status(400).json({ message: `Enter a valid ${field} (up to ${limit} characters).` });
    }
    profile[field] = value.trim();
  }
  profile.gstin = profile.gstin.toUpperCase();
  if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/.test(profile.gstin) ||
      (req.body.stateCode != null && req.body.stateCode !== profile.gstin.slice(0, 2))) {
    return res.status(400).json({ message: "Check the GSTIN and its two-digit state code." });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.email) ||
      !/^[+\d(), -]+$/.test(profile.phone) || profile.phone.replace(/\D/g, "").length < 7 ||
      !/^(https?:\/\/)?[a-z0-9.-]+\.[a-z]{2,}(\/\S*)?$/i.test(profile.website)) {
    return res.status(400).json({ message: "Check the phone number, email and website." });
  }
  try {
    res.json(await profiles.saveInvoiceProfile(profile));
  } catch {
    res.status(500).json({ message: "Could not save resort details." });
  }
});

// Anyone with a valid token can read settings
router.get("/", authMiddleware, settingsController.getSettings);

// Only admin can update settings
router.put("/", authMiddleware, roleMiddleware(["admin"]), settingsController.updateSettings);

// HAG-23: side-effect-free WhatsApp gateway probe (exercises the HAG-13
// circuit breaker). Admin-only, like every other settings write.
router.post(
  "/test-connection",
  authMiddleware,
  roleMiddleware(["admin"]),
  settingsController.testConnection,
);

module.exports = router;