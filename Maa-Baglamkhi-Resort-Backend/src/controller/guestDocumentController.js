const {signedUpload} = require("../utils/uploadLinks");
const withLink = row => ({...row,file_url:signedUpload(row.file_url)});
const db = require("../config/db");
const fs = require("fs");
const path = require("path");
const GuestIdentificationsModel = require("../models/GuestIdentificationsModel");


const normalizeDocumentType = (value) => {
  const normalized = String(value || "").trim().toLowerCase();
  const allowedTypes = ["checkin_form", "guest_photo", "signature", "id_proof"];
  return allowedTypes.includes(normalized) ? normalized : "checkin_form";
};

const parseBoolean = (value) => ["1", "true", "yes", "on"].includes(String(value || "").trim().toLowerCase());

exports.uploadByBooking = async (req, res) => {
  const bookingId = Number(req.params.bookingId);

  const discard = () => req.file?.path && fs.promises.unlink(req.file.path).catch(() => {});
  let stored = false;
  if (!bookingId) {
    discard();
    return res.status(400).json({ message: "Valid booking id is required" });
  }

  if (!req.file) {
    return res.status(400).json({ message: "Document image is required" });
  }

  try {
    // v4 identity lives in bookings + booking_guests + guest_profiles. The
    // legacy `guests` table is empty (no booking_id column), so a lookup
    // against it 404s every real booking — the upload button looked broken.
    const [bookingRows] = await db.query(
      `SELECT b.id AS booking_id, b.booking_code,
              bg.guest_profile_id AS guest_id,
              bg.first_name, bg.last_name
       FROM bookings b
       LEFT JOIN (
         SELECT booking_id, guest_profile_id, first_name, last_name
         FROM booking_guests
         WHERE is_primary = 1
       ) bg ON bg.booking_id = b.id
       WHERE b.id = ?
       LIMIT 1`,
      [bookingId],
    );
    const guest = bookingRows[0];

    if (!guest) {
      discard();
      return res.status(404).json({ message: "Booking not found" });
    }

    const guestName =
      `${guest.first_name || ""} ${guest.last_name || ""}`.trim() || null;

    const fileUrl = `/uploads/${req.file.filename}`;

    const result = await db.query(
      `INSERT INTO guest_identifications (booking_id, guest_profile_id, id_type, id_number, document_type, file_url, notes, uploaded_by, is_accepted, created_at)
       VALUES (?, ?, 'other', '', ?, ?, ?, ?, ?, NOW())`,
      [
        bookingId,
        guest.guest_id,
        normalizeDocumentType(req.body.documentType),
        fileUrl,
        req.body.notes || null,
        req.body.uploadedBy || null,
        parseBoolean(req.body.termsAccepted) ? 1 : 0,
      ]
    );
    stored = true;
    const insertId = result[0]?.insertId || result.insertId;

    const documents = await GuestIdentificationsModel.findByBookingId(bookingId);
    const document = documents.find((row) => Number(row.id) === Number(insertId)) || null;

    res.status(201).json({
      message: "Guest document uploaded successfully",
      bookingId,
      bookingCode: guest.booking_code || "",
      guestName: guestName || "",
      document: document && withLink(document),
    });
  } catch (error) {
    if (!stored) discard();
    if (process.env.NODE_ENV !== "test") {
      console.error("Guest document upload failed:", error);
    }
    res.status(500).json({ message: "Guest document upload failed", error: error.message });
  }
};

exports.deleteByBooking = async (req, res) => {
  const bookingId = Number(req.params.bookingId);
  const documentId = Number(req.params.documentId);

  if (!bookingId) {
    return res.status(400).json({ message: "Valid booking id is required" });
  }
  if (!documentId) {
    return res.status(400).json({ message: "Valid document id is required" });
  }

  try {
    const [rows] = await db.query(
      "SELECT id, file_url FROM guest_identifications WHERE id = ? AND booking_id = ? LIMIT 1",
      [documentId, bookingId],
    );
    const row = rows[0];

    if (!row) {
      return res.status(404).json({ message: "Guest document not found" });
    }

    await db.query(
      "DELETE FROM guest_identifications WHERE id = ? AND booking_id = ?",
      [documentId, bookingId],
    );

    const uploadsDir = path.join(__dirname, "..", "uploads");
    if (row.file_url && row.file_url.startsWith("/uploads/")) {
      const target = path.resolve(uploadsDir, path.basename(row.file_url));
      fs.promises.unlink(target).catch(() => {});
    }

    res.json({ message: "Guest document deleted successfully", documentId });
  } catch (error) {
    if (process.env.NODE_ENV !== "test") {
      console.error("Guest document delete failed:", error);
    }
    res.status(500).json({ message: "Guest document delete failed", error: error.message });
  }
};

exports.listByBooking = async (req, res) => {
  const bookingId = Number(req.params.bookingId);

  if (!bookingId) {
    return res.status(400).json({ message: "Valid booking id is required" });
  }

  try {
    const documents = await GuestIdentificationsModel.findByBookingId(bookingId);
    res.json(documents.map(withLink));
  } catch (error) {
    if (process.env.NODE_ENV !== "test") {
      console.error("Guest document fetch failed:", error);
    }
    res.status(500).json({ message: "Guest document fetch failed", error: error.message });
  }
};
