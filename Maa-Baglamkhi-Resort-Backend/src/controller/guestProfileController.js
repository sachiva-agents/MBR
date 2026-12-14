const db = require("../config/db");
const GuestIdentificationsModel = require("../models/GuestIdentificationsModel");

const documentsForBookings = async (bookingIds) => {
  const ids = (bookingIds || [])
    .map((id) => Number(id))
    .filter((id) => Number.isFinite(id) && id > 0);

  if (!ids.length) return [];

  const rows = await GuestIdentificationsModel.findAll();
  return rows.filter((row) => ids.includes(Number(row.booking_id)));
};

const docsForBookingId = async (bookingId) => {
  const id = Number(bookingId);
  if (!Number.isFinite(id) || id <= 0) return [];

  const rows = await GuestIdentificationsModel.findAll();
  return rows.filter((row) => Number(row.booking_id) === id);
};

// Guest names live in guest_profiles (via booking_guests) and/or
// booking_rooms.guest_name in the v4 schema — never on a `guests` table.
const GUEST_NAME_SQL = `COALESCE(
  NULLIF((
    SELECT TRIM(CONCAT(COALESCE(gp.first_name, ''), ' ', COALESCE(gp.last_name, '')))
    FROM booking_guests bg
    LEFT JOIN guest_profiles gp ON gp.id = bg.guest_profile_id
    WHERE bg.booking_id = b.id
    ORDER BY bg.is_primary DESC, bg.id ASC
    LIMIT 1
  ), ''),
  NULLIF((
    SELECT br.guest_name FROM booking_rooms br
    WHERE br.booking_id = b.id AND NULLIF(TRIM(br.guest_name), '') IS NOT NULL
    ORDER BY br.id ASC LIMIT 1
  ), ''),
  ''
)`;

const GUEST_PHONE_SQL = `(
  SELECT gp.phone FROM booking_guests bg
  LEFT JOIN guest_profiles gp ON gp.id = bg.guest_profile_id
  WHERE bg.booking_id = b.id
  ORDER BY bg.is_primary DESC, bg.id ASC
  LIMIT 1
)`;

const GUEST_EMAIL_SQL = `(
  SELECT gp.email FROM booking_guests bg
  LEFT JOIN guest_profiles gp ON gp.id = bg.guest_profile_id
  WHERE bg.booking_id = b.id
  ORDER BY bg.is_primary DESC, bg.id ASC
  LIMIT 1
)`;

const loadProfileForMobile = async (mobile) => {
  const [bookings] = await db.query(
    `SELECT
       b.id           AS bookingId,
       b.booking_code AS bookingCode,
       b.check_in,
       b.check_out,
       b.status AS booking_status,
       COALESCE(pay.paidAmount, 0)                      AS paidAmount,
       0                                                AS discountAmount,
       COALESCE(pay.refundAmount, 0)                    AS refundAmount,
       COALESCE(rms.totalAmount, 0)                     AS totalAmount,
       (
         COALESCE(rms.totalAmount, 0) -
         (COALESCE(pay.paidAmount, 0) - COALESCE(pay.refundAmount, 0))
       )                                                AS remainingAmount,
       rms.rooms
     FROM bookings b
     LEFT JOIN (
       SELECT booking_id,
              SUM(CASE WHEN payment_type = 'refund' THEN 0 ELSE amount END) AS paidAmount,
              SUM(CASE WHEN payment_type = 'refund' THEN amount ELSE 0 END) AS refundAmount
       FROM (
         SELECT MAX(id) AS last_id FROM payments
         WHERE status = 'completed' AND bill_id IS NOT NULL
         GROUP BY bill_id
         UNION ALL
         SELECT id FROM payments WHERE status = 'completed' AND bill_id IS NULL
       ) dedup
       JOIN payments ON payments.id = dedup.last_id
       GROUP BY booking_id
     ) pay ON pay.booking_id = b.id
     LEFT JOIN (
       SELECT br.booking_id,
              SUM(br.total) AS totalAmount,
              GROUP_CONCAT(DISTINCT r.room_number ORDER BY r.room_number SEPARATOR ', ') AS rooms
       FROM booking_rooms br
       LEFT JOIN rooms r ON r.id = br.room_id
       GROUP BY br.booking_id
     ) rms ON rms.booking_id = b.id
     WHERE b.id IN (
       SELECT bg.booking_id FROM booking_guests bg
       LEFT JOIN guest_profiles gp ON gp.id = bg.guest_profile_id
       WHERE gp.phone = ?
     )
     ORDER BY b.id DESC`,
    [mobile],
  );

  const stats = bookings.reduce(
    (acc, b) => {
      acc.totalStays += 1;
      acc.totalRevenue += Number(b.paidAmount || 0);
      if (b.check_in && b.check_out) {
        const nights =
          (new Date(b.check_out) - new Date(b.check_in)) / 86_400_000;
        acc.totalNights += Math.max(Math.round(nights), 0);
      }
      return acc;
    },
    { totalStays: 0, totalRevenue: 0, totalNights: 0 },
  );

  return { bookings, stats, latestDocument: null };
};

const profileWithDocuments = async (bookingIds) => {
  const documents = await documentsForBookings(bookingIds);
  return {
    documents,
    latestDocument: documents[0] || null,
  };
};

exports.search = async (req, res) => {
  const query = String(req.query.q || "").trim();
  const bookingId = Number(req.query.bookingId || 0);

  try {
    if (bookingId) {
      const [bookingRows] = await db.query(
        `SELECT b.id, b.status, b.check_in, b.check_out,
                ${GUEST_NAME_SQL}   AS guest_name,
                ${GUEST_PHONE_SQL}  AS mobile,
                ${GUEST_EMAIL_SQL}  AS guest_email
         FROM bookings b
         WHERE b.id = ?
         LIMIT 1`,
        [bookingId],
      );

      if (!bookingRows.length) {
        return res.json(null);
      }

      const guest = bookingRows[0];

      if (!guest.mobile) {
        return res.json({
          guest,
          bookings: [{ ...guest, bookingId: guest.id }],
          stats: { totalStays: 0, totalRevenue: 0, totalNights: 0 },
          documents: [],
          latestDocument: null,
        });
      }

      const profile = await loadProfileForMobile(guest.mobile);
      const documents = await profileWithDocuments(
        profile.bookings.map((b) => b.bookingId),
      );
      return res.json({ guest, ...profile, ...documents });
    }

    if (!query) {
      return res.status(400).json({ error: "Query parameter 'q' or 'bookingId' is required" });
    }

    const [guestRows] = await db.query(
      `SELECT b.id, b.status, b.check_in, b.check_out,
              ${GUEST_NAME_SQL}   AS guest_name,
              ${GUEST_PHONE_SQL}  AS mobile,
              ${GUEST_EMAIL_SQL}  AS guest_email
       FROM bookings b
       WHERE ${GUEST_PHONE_SQL} LIKE ? OR LOWER(${GUEST_NAME_SQL}) LIKE LOWER(?)
       ORDER BY b.id DESC
       LIMIT 1`,
      [`%${query}%`, `%${query}%`],
    );

    if (!guestRows.length) {
      return res.json(null);
    }

    const guest = guestRows[0];
    const profile = guest.mobile
      ? await loadProfileForMobile(guest.mobile)
      : { bookings: [], stats: { totalStays: 0, totalRevenue: 0, totalNights: 0 } };
    const documents = await profileWithDocuments(
      profile.bookings.map((b) => b.bookingId),
    );

    res.json({ guest, ...profile, ...documents });
  } catch (err) {
    console.error("[guestProfile] search error:", err);
    res.status(500).json({ error: "Failed to search guest profile" });
  }
};

// HAG-39 — browse endpoint. The Guest Profile screen was search-only, with no
// way to list guests. This returns the distinct guests (deduped by phone,
// since the same person's repeated bookings create duplicate guest_profiles
// rows keyed on the same phone) plus FRESH per-person stay stats. The
// total_stays / total_spend columns on guest_profiles are never maintained, so
// we compute them here instead of trusting them. Existing /guest-profile and
// /guests/search are untouched.
exports.browse = async (req, res) => {
  try {
    // (1) identity + stay counts + last stay, grouped by phone.
    // A person's N bookings fan out into N booking_guests links across their
    // (possibly duplicate) guest_profiles rows; COUNT(DISTINCT booking_id) is
    // fan-out-safe, and we keep the lowest profile id as the representative.
    const [browseRows] = await db.query(
      `SELECT
         gp.phone AS phone,
         COALESCE(
           MAX(NULLIF(TRIM(CONCAT(gp.first_name, ' ', COALESCE(gp.last_name, ''))), '')),
           'Guest'
         ) AS name,
         MAX(NULLIF(gp.email, '')) AS email,
         MIN(gp.id) AS profileId,
         COUNT(DISTINCT bg.booking_id) AS stays,
         MAX(b.check_out) AS lastStay
       FROM guest_profiles gp
       LEFT JOIN booking_guests bg ON bg.guest_profile_id = gp.id
       LEFT JOIN bookings b ON b.id = bg.booking_id
       WHERE gp.phone IS NOT NULL AND TRIM(gp.phone) <> ''
       GROUP BY gp.phone
       ORDER BY name`,
    );

    // (2) per-person total spend — the booking ids a phone participates in,
    // joined to the same de-duplicated completed-payment total the profile
    // detail (loadProfileForMobile) uses, so browse and detail agree.
    const [spendRows] = await db.query(
      `SELECT bgp.phone AS phone, COALESCE(SUM(pb.paid), 0) AS totalSpend
       FROM (
         SELECT DISTINCT bg2.booking_id, gp2.phone AS phone
         FROM booking_guests bg2
         JOIN guest_profiles gp2 ON gp2.id = bg2.guest_profile_id
         WHERE gp2.phone IS NOT NULL AND TRIM(gp2.phone) <> ''
       ) bgp
       JOIN (
         SELECT booking_id,
                SUM(CASE WHEN payment_type = 'refund' THEN 0 ELSE amount END) AS paid
         FROM (
           SELECT MAX(id) AS last_id FROM payments
           WHERE status = 'completed' AND bill_id IS NOT NULL
           GROUP BY bill_id
           UNION ALL
           SELECT id FROM payments WHERE status = 'completed' AND bill_id IS NULL
         ) dedup
         JOIN payments p ON p.id = dedup.last_id
         GROUP BY booking_id
       ) pb ON pb.booking_id = bgp.booking_id
       GROUP BY bgp.phone`,
    );

    const spendByPhone = {};
    for (const r of spendRows) spendByPhone[String(r.phone)] = Number(r.totalSpend) || 0;

    const guests = (browseRows || []).map((r) => ({
      phone: r.phone,
      name: r.name || "Guest",
      email: r.email || null,
      profileId: r.profileId,
      stays: Number(r.stays) || 0,
      totalSpend: spendByPhone[String(r.phone)] || 0,
      lastStay: r.lastStay || null,
    }));

    res.json(guests);
  } catch (err) {
    console.error("[guestProfile] browse error:", err);
    res.status(500).json({ error: "Failed to list guests" });
  }
};

exports.searchList = async (req, res) => {
  const query = String(req.query.q || "").trim();
  try {
    if (!query) {
      return res.json([]);
    }

    const [rows] = await db.query(
      `SELECT b.id, b.status, b.check_in, b.check_out,
              ${GUEST_NAME_SQL}   AS guest_name,
              ${GUEST_PHONE_SQL}  AS mobile,
              ${GUEST_EMAIL_SQL}  AS guest_email
       FROM bookings b
       WHERE ${GUEST_PHONE_SQL} LIKE ? OR LOWER(${GUEST_NAME_SQL}) LIKE LOWER(?)
       ORDER BY b.id DESC
       LIMIT 20`,
      [`%${query}%`, `%${query}%`],
    );

    res.json(rows || []);
  } catch (err) {
    console.error("[guestProfile] searchList error:", err);
    res.status(500).json({ error: "Failed to search guests" });
  }
};
