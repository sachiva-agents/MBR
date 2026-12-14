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

// HAG-41 D1: a cancelled booking is NOT a stay. Every guest-stay aggregation
// (browse stays/spend/lastStay, detail list + stats) filters these out.
// cancelBooking writes status = 'cancelled'; the IFNULL pattern matches the
// getAllBookings status guards elsewhere in this app (bookingController).
const ACTIVE_BOOKING_SQL = `LOWER(IFNULL(b.status, 'confirmed')) <> 'cancelled'`;

// The guest-stay rows a profile detail shows: the same de-duplicated
// completed-payment totals and room charges the rest of the app uses.
// WHERE + ORDER BY are supplied by the caller (phone vs name-only lookup).
const GUEST_BOOKINGS_SELECT = `SELECT
       b.id           AS bookingId,
       b.booking_code AS bookingCode,
       b.check_in,
       b.check_out,
       b.status AS booking_status,
       COALESCE(pay.paidAmount, 0)                      AS paidAmount,
       0                                                AS discountAmount,
       COALESCE(pay.refundAmount, 0)                    AS refundAmount,
       COALESCE(rms.totalAmount, 0)                      AS totalAmount,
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
     ) rms ON rms.booking_id = b.id`;

// The de-duplicated completed-payment total per booking, reused by the browse
// spend aggregation so browse and detail agree on money.
const BOOKING_PAID_TOTAL_SQL = `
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
       GROUP BY booking_id`;

// The coalesced "primary guest phone for booking X" — inlined with caller
// aliases because a scalar subquery cannot be parameterised.
const phoneSubqueryFor = (bookingAlias) => `(
  SELECT gp.phone FROM booking_guests bg
  LEFT JOIN guest_profiles gp ON gp.id = bg.guest_profile_id
  WHERE bg.booking_id = ${bookingAlias}.id
  ORDER BY bg.is_primary DESC, bg.id ASC
  LIMIT 1
)`;

// A phone-less booking's stored phone materializes as '' (guest_profiles.phone
// is NOT NULL on this non-strict server), not NULL, so "no phone" is a
// TRIM+NULLIF test, not a bare IS NULL. Used by every "phone-less guest"
// predicate so name-only browse rows and the detail name-fallback agree.
const guestPhoneIsNull = (bookingAlias) =>
  `NULLIF(TRIM(${phoneSubqueryFor(bookingAlias)}), '') IS NULL`;

const guestBookingsFor = async (whereSql, params) => {
  const [bookings] = await db.query(
    `${GUEST_BOOKINGS_SELECT}
     WHERE ${whereSql} AND ${ACTIVE_BOOKING_SQL}
     ORDER BY b.id DESC`,
    params,
  );

  // HAG-41 D1: stats over the SAME non-cancelled set as the list above —
  // cancelled rows no longer reach the reduce.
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

const loadProfileForMobile = (mobile) =>
  guestBookingsFor(
    `b.id IN (
       SELECT bg.booking_id FROM booking_guests bg
       LEFT JOIN guest_profiles gp ON gp.id = bg.guest_profile_id
       WHERE gp.phone = ?
     )`,
    [mobile],
  );

// HAG-41 D2: a walk-in known by NAME only — a booking whose coalesced guest
// phone is null but whose (coalesced) guest name matches exactly. Used as a
// fallback when the phone lookup returns zero stays.
const loadProfileForName = (name) =>
  guestBookingsFor(
    `LOWER(TRIM(${GUEST_NAME_SQL})) = LOWER(?) AND ${guestPhoneIsNull("b")}`,
    [name],
  );

// A name-based search's newest matching booking may be cancelled and phone-
// less (its stored phone is ''), which would hide the guest's ACTIVE booking
// under another coalesced-phone value. The coalesced guest phone across the
// person's ACTIVE bookings named X is the representative phone — browse's
// phone section and this fallback then see the same stays. Returns null when
// the person truly has no phone anywhere (walk-in) — loadProfileForName is
// the fallback for that case.
const coalescedPhoneForName = async (name) => {
  const [rows] = await db.query(
    `SELECT DISTINCT ${GUEST_PHONE_SQL} AS phone
     FROM bookings b
     WHERE LOWER(TRIM(${GUEST_NAME_SQL})) = LOWER(?)
       AND ${ACTIVE_BOOKING_SQL}
       AND NULLIF(TRIM(${GUEST_PHONE_SQL}), '') IS NOT NULL
     ORDER BY b.id DESC
     LIMIT 1`,
    [name],
  );
  return rows.length ? String(rows[0].phone) : null;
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
    const emptyProfile = {
      bookings: [],
      stats: { totalStays: 0, totalRevenue: 0, totalNights: 0 },
    };
    let profile;
    if (guest.mobile) {
      // Existing phone-first behavior — unchanged (HAG-41 keeps it).
      profile = await loadProfileForMobile(guest.mobile);
    } else {
      profile = emptyProfile;
    }
    // HAG-41 D2: the phone lookup came back with ZERO stays. Two causes:
    // (a) the person's ACTIVE bookings carry a coalesced phone that this
    // search row did not expose (e.g. the newest matching booking is a
    // cancelled / phone-less walk-in rebooking that hid the guest's real
    // phone behind another coalesced value) — retry with the coalesced
    // phone so their phone-keyed stays are not lost; (b) a walk-in known by
    // name only (their stay lives in booking_rooms.guest_name, stored phone
    // '') — the exact name fallback. When every lookup is empty the pre-fix
    // empty response stands.
    if (!profile.bookings.length) {
      const coalescedPhone = await coalescedPhoneForName(guest.guest_name);
      if (coalescedPhone) {
        profile = await loadProfileForMobile(coalescedPhone);
      }
      if (!profile.bookings.length) {
        const byName = await loadProfileForName(guest.guest_name);
        if (byName.bookings.length) profile = byName;
      }
    }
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
    //
    // HAG-41 D1: a cancelled booking is not a stay, so stays/lastStay are
    // computed over NON-cancelled bookings only. The conditional aggregate
    // keeps the phone's guest row in the list (it is a registered guest) while
    // a guest whose only booking is cancelled correctly reads stays=0.
    const phoneRowsSql =
      `SELECT
         gp.phone AS phone,
         COALESCE(
           MAX(NULLIF(TRIM(CONCAT(gp.first_name, ' ', COALESCE(gp.last_name, ''))), '')),
           'Guest'
         ) AS name,
         MAX(NULLIF(gp.email, '')) AS email,
         MIN(gp.id) AS profileId,
         COUNT(DISTINCT CASE WHEN ${ACTIVE_BOOKING_SQL} THEN b.id END) AS stays,
         MAX(CASE WHEN ${ACTIVE_BOOKING_SQL} THEN b.check_out END) AS lastStay
       FROM guest_profiles gp
       LEFT JOIN booking_guests bg ON bg.guest_profile_id = gp.id
       LEFT JOIN bookings b ON b.id = bg.booking_id
       WHERE gp.phone IS NOT NULL AND TRIM(gp.phone) <> ''
       GROUP BY gp.phone
       ORDER BY name`;
    const [phoneRows] = await db.query(phoneRowsSql);

    // (2) per-person total spend — the booking ids a phone participates in,
    // joined to the same de-duplicated completed-payment total the profile
    // detail (loadProfileForMobile) uses, so browse and detail agree.
    // HAG-41 D1: cancelled bookings are excluded from the spend total too.
    const [spendRows] = await db.query(
      `SELECT bgp.phone AS phone, COALESCE(SUM(pb.paid), 0) AS totalSpend
       FROM (
         SELECT DISTINCT bg2.booking_id, gp2.phone AS phone
         FROM booking_guests bg2
         JOIN guest_profiles gp2 ON gp2.id = bg2.guest_profile_id
         JOIN bookings b2 ON b2.id = bg2.booking_id
         WHERE gp2.phone IS NOT NULL AND TRIM(gp2.phone) <> ''
           AND ${ACTIVE_BOOKING_SQL.replace("b.status", "b2.status")}
       ) bgp
       JOIN (
         ${BOOKING_PAID_TOTAL_SQL}
       ) pb ON pb.booking_id = bgp.booking_id
       GROUP BY bgp.phone`,
    );

    const spendByPhone = {};
    for (const r of spendRows) spendByPhone[String(r.phone)] = Number(r.totalSpend) || 0;

    const guests = (phoneRows || []).map((r) => ({
      phone: r.phone,
      name: r.name || "Guest",
      email: r.email || null,
      profileId: r.profileId,
      stays: Number(r.stays) || 0,
      totalSpend: spendByPhone[String(r.phone)] || 0,
      lastStay: r.lastStay || null,
    }));

    // HAG-41 D2: NAME-ONLY guests. Walk-in bookings whose coalesced guest
    // phone is NULL carry their guest only in booking_rooms.guest_name, so
    // the phone-keyed queries above can never see them. Add one row per
    // distinct (case-insensitive) non-empty booking_rooms.guest_name across
    // phone-less, non-cancelled bookings, with the same fan-out-safe
    // stays/lastStay/spend as the phone section. They come after the phone
    // rows and carry phone=null / profileId=null.
    const [nameRows] = await db.query(
      `SELECT
         LOWER(TRIM(br.guest_name)) AS keyName,
         TRIM(MAX(br.guest_name)) AS name,
         COUNT(DISTINCT CASE WHEN ${ACTIVE_BOOKING_SQL} THEN b.id END) AS stays,
         MAX(CASE WHEN ${ACTIVE_BOOKING_SQL} THEN b.check_out END) AS lastStay
       FROM booking_rooms br
       JOIN bookings b ON b.id = br.booking_id
       WHERE ${guestPhoneIsNull("b")}
         AND TRIM(br.guest_name) <> ''
         AND ${ACTIVE_BOOKING_SQL}
       GROUP BY keyName
       ORDER BY name`,
    );

    // Distinct booking ids per name first, then join the per-booking paid
    // total ONCE per booking (booking_rooms can hold several room rows per
    // booking; joining them straight to pb would multiply the spend).
    const [nameSpendRows] = await db.query(
      `SELECT bgp.keyName, COALESCE(SUM(pb.paid), 0) AS totalSpend
       FROM (
         SELECT DISTINCT b.id, LOWER(TRIM(br.guest_name)) AS keyName
         FROM booking_rooms br
         JOIN bookings b ON b.id = br.booking_id
         WHERE ${guestPhoneIsNull("b")}
           AND TRIM(br.guest_name) <> ''
           AND ${ACTIVE_BOOKING_SQL}
       ) bgp
       JOIN (
         ${BOOKING_PAID_TOTAL_SQL}
       ) pb ON pb.booking_id = bgp.id
       GROUP BY bgp.keyName`,
    );
    const spendByName = {};
    for (const r of nameSpendRows) spendByName[String(r.keyName)] = Number(r.totalSpend) || 0;

    for (const r of nameRows || []) {
      guests.push({
        phone: null,
        name: r.name,
        email: null,
        profileId: null,
        stays: Number(r.stays) || 0,
        totalSpend: spendByName[String(r.keyName)] || 0,
        lastStay: r.lastStay || null,
      });
    }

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
