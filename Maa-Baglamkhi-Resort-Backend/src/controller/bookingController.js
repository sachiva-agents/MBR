const completedPayments = require("../utils/completedPayments");
const atomicWrite = require("../utils/atomicWrite");
const resortProfiles = require("../models/ResortProfilesModel");
const stay = require("../utils/stayBalance");
const crypto = require("crypto");
const db = require("../config/db");

const roomInventoryModel = require("../models/hotelRoomInventoryModel");
const BookingSourcesModel = require("../models/BookingSourcesModel");
const ResortProfilesModel = require("../models/ResortProfilesModel");
const BookingsModel = require("../models/BookingsModel");
const PaymentsModel = require("../models/PaymentsModel");
const BillsModel = require("../models/BillsModel");
const RatePlansModel = require("../models/RatePlansModel");
const UsersModel = require("../models/UsersModel");

// WhatsApp helpers — wrapped in try/catch so failures never break the booking flow.
let WhatsAppService;
let InvoicePdfService;
try {
  WhatsAppService = require("../services/whatsappService");
} catch (e) {
  WhatsAppService = null;
}
try {
  InvoicePdfService = require("../services/invoicePdfService");
} catch (e) {
  InvoicePdfService = null;
}

const fireWhatsAppInvoice = async (bookingId) => {
  if (!WhatsAppService || !InvoicePdfService) return;
  try {
    const InvoiceModel = require("../models/InvoiceModel");
    const invoice = await InvoiceModel.generateCustomerInvoice(Number(bookingId));
    if (!invoice) return;
    const pdf = await InvoicePdfService.generateInvoicePdf(invoice);
    // HAG-23: admin's in-app Settings value (public base URL) wins, live;
    // then .env, then the localhost fallback.
    const publicBase =
      (require("../services/dynamicSettings").getPublicBaseUrl() ||
        process.env.PUBLIC_BASE_URL ||
        process.env.CLIENT_URL ||
        `http://localhost:${process.env.PORT || 5002}`).replace(/\/+$/, "");
    const fileUrl = publicBase + require("../utils/uploadLinks").signedUpload("/uploads/invoices/" + pdf.fileName, 86400);
    const filePath = pdf.filePath;
    const guestName = invoice.customerName || "Valued Guest";
    const resort = await resortProfiles.forPrint();
    const message = `Dear ${guestName},\n\nThank you for staying at ${resort.name}.\n\nYour invoice ${invoice.invoiceNo || ""} is attached.\nTotal: ₹${invoice.totalAmount?.toFixed(2) || "0.00"}\n\nRegards,\n${resort.name}`;
    const customer = WhatsAppService.normalizePhoneNumber(invoice.phone);
    if (customer) {
      await WhatsAppService.sendWhatsAppMessage({
        number: customer,
        message,
        fileUrl,
        filePath,
        fileName: pdf.fileName,
      });
    }
    // Resolve admin phone from register table (not from env/ADMIN_WHATSAPP_NUMBER)
    let adminNumber = "";
    try {
      const [adminRows] = await db.query(
        "SELECT id, name, email, phone FROM register WHERE LOWER(role) = 'admin' AND phone IS NOT NULL AND TRIM(phone) <> '' ORDER BY id ASC LIMIT 1"
      );
      adminNumber = adminRows?.[0]?.phone || "";
    } catch (e) {
      // ignore — admin will be skipped
    }
    if (adminNumber) {
      const adminMsg = `Invoice sent to ${guestName} for booking ${invoice.invoiceNo || bookingId}. Total: ₹${invoice.totalAmount?.toFixed(2) || "0.00"}`;
      await WhatsAppService.sendWhatsAppMessage({
        number: adminNumber,
        message: adminMsg,
        fileUrl,
        filePath,
        fileName: pdf.fileName,
      });
    }
  } catch (err) {
    if (process.env.NODE_ENV !== "test") {
      console.error("[WhatsApp] auto-send failed for booking", bookingId, err.message);
    }
  }
};

const query = async (sql, params = []) => {
  try {
    const [results] = await db.query(sql, params);
    return results;
  } catch (error) {
    // Older installations can serve guest reads before the optional profile
    // columns migrate. Never retry a write or suppress unrelated SQL errors.
    if (error.code !== "ER_BAD_FIELD_ERROR" || !/^\s*SELECT\b/i.test(sql) ||
        !sql.includes(primaryGuestJoin) || !/gp\.(owner_name|company_name|company_gst)\b/.test(error.sqlMessage)) {
      throw error;
    }
    const [columns] = await db.query("SHOW COLUMNS FROM guest_profiles");
    const existing = new Set(columns.map(column => column.Field));
    const compatible = primaryGuestJoin.replace(
      /MIN\(gp\.(owner_name|company_name|company_gst)\)/g,
      (expression, field) => existing.has(field) ? expression : "NULL"
    );
    const [results] = await db.query(sql.replace(primaryGuestJoin, compatible), params);
    return results;
  }
};

// ─── Date helpers ─────────────────────────────────────────────────────────────
// mysql2 hands DATE/DATETIME columns back as JS Date objects, so
// String(date).slice(0, 10) yields "Sun Mar 01" rather than "2026-03-01".
// Anything that compares or formats a date column has to go through this.
const toDateOnly = (value) => {
  if (!value) return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return value.toISOString().slice(0, 10);
  }
  const text = String(value).trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null;
};

// ─── v4 join fragments ────────────────────────────────────────────────────────
// The legacy `guests`/`other_booking`/`room_tariff`/`pax`/`companies` tables were
// replaced by the v4 schema. Guest identity now lives in `guest_profiles`
// (linked through `booking_guests`) and/or on `booking_rooms.guest_name`; room
// lines and pax live on `booking_rooms`; payments live in `payments`. These
// fragments all start from an aliased `bookings b` and always LEFT JOIN so a
// booking with no linked guest / rooms still returns a row.
const primaryGuestJoin = `
  LEFT JOIN (
    SELECT bg.booking_id,
           SUBSTRING_INDEX(
             GROUP_CONCAT(
               TRIM(CONCAT(COALESCE(gp.first_name, ''), ' ', COALESCE(gp.last_name, '')))
               ORDER BY bg.is_primary DESC, bg.id SEPARATOR '|'
             ),
             '|', 1
           ) AS guest_name,
           MIN(gp.phone)         AS mobile,
           MIN(gp.email)         AS guest_email,
           MIN(gp.address_line1) AS address,
           MIN(gp.owner_name)    AS owner_name,
           -- HAG-45 B6: Company + GST round-trip through the same join as
           -- owner_name so getFullBooking can read them back on reopen.
           MIN(gp.company_name)  AS company_name,
           MIN(gp.company_gst)   AS company_gst,
           MIN(gp.country)       AS country,
           MIN(gp.state)         AS state,
           MIN(gp.city)          AS city,
           MIN(gp.pincode)       AS pincode
    FROM booking_guests bg
    LEFT JOIN guest_profiles gp ON gp.id = bg.guest_profile_id
    GROUP BY bg.booking_id
  ) pg ON pg.booking_id = b.id`;

const roomGuestJoin = `
  LEFT JOIN (
    SELECT booking_id, MIN(guest_name) AS guest_name
    FROM booking_rooms
    WHERE NULLIF(TRIM(guest_name), '') IS NOT NULL
    GROUP BY booking_id
  ) brg ON brg.booking_id = b.id`;

const roomsJoin = `
  LEFT JOIN (
    SELECT br.booking_id,
           GROUP_CONCAT(DISTINCT r.room_number ORDER BY r.room_number SEPARATOR ', ') AS rooms
    FROM booking_rooms br
    JOIN rooms r ON r.id = br.room_id
    GROUP BY br.booking_id
  ) rms ON rms.booking_id = b.id`;

const roomDetailsJoin = `
  LEFT JOIN (
    SELECT br.booking_id,
           GROUP_CONCAT(
             DISTINCT CONCAT(
               r.room_number, ' | ID ', COALESCE(CAST(r.id AS CHAR), '-'), ' | ', COALESCE(rc.name, 'Room')
             )
             ORDER BY r.room_number SEPARATOR ' || '
           ) AS roomDetails
    FROM booking_rooms br
    LEFT JOIN rooms r            ON r.id = br.room_id
    LEFT JOIN room_categories rc ON rc.id = br.category_id
    GROUP BY br.booking_id
  ) rdt ON rdt.booking_id = b.id`;

const paymentsJoin = `
  LEFT JOIN (
    SELECT booking_id,
           SUM(CASE WHEN payment_type = 'refund' THEN 0 ELSE amount END) AS paidAmount,
           SUM(CASE WHEN payment_type = 'refund' THEN amount ELSE 0 END) AS refundAmount,
           SUBSTRING_INDEX(GROUP_CONCAT(payment_method_id ORDER BY id DESC), ',', 1) AS lastMethodId
    FROM ${completedPayments} p
    GROUP BY booking_id
  ) pay ON pay.booking_id = b.id
  LEFT JOIN payment_methods pm ON pm.id = pay.lastMethodId`;


const guestIdJoin = `
  LEFT JOIN (
    -- One row per booking: the earliest ID entry captured for it. Uses
    -- MIN()/SUBSTRING_INDEX(GROUP_CONCAT(...)) rather than a bare LIMIT 1,
    -- which in a derived table would return a single row for the WHOLE
    -- result set instead of one row per booking.
    SELECT
      gi.booking_id,
      SUBSTRING_INDEX(GROUP_CONCAT(gi.id_type ORDER BY gi.id ASC), ',', 1)   AS id_proof_type,
      SUBSTRING_INDEX(GROUP_CONCAT(gi.id_number ORDER BY gi.id ASC), ',', 1) AS id_proof_number
    FROM guest_identifications gi
    WHERE gi.booking_id IS NOT NULL
    GROUP BY gi.booking_id
  ) gid ON gid.booking_id = b.id`;

const bookingRoomsTotalJoin = `
  LEFT JOIN (
    -- Stored booking_rooms.total is PRE-tax; every screen and the invoice
    -- bill GST-inclusive, so the join adds each row's own rate back
    -- (legacy rows read 0 → 5%, matching the getFullBooking reader).
    SELECT booking_id,
           SUM(total * (1 + COALESCE(NULLIF(gst_percent, 0), 5) / 100)) AS totalAmount
    FROM booking_rooms
    GROUP BY booking_id
  ) bt ON bt.booking_id = b.id`;

// HAG-45 B7: keep the bookings-level pax/room rollups in sync with the
// booking_rooms lines. createGuest writes them once from the create payload
// (which carries no per-room pax — the pax POSTs land a moment later), and
// neither updateTariff nor updateFullBooking ever re-synced them, so a
// re-save that added a room line or reset a line's pax left the aggregate
// stale (the "5 guests across 2 rooms records 4" report). total_rooms is
// monotonic: the edit path never deletes room lines.
const syncBookingPaxRollup = async (bookingId, run = query) => {
  // IFNULL(SUM, 0) over the correlated subquery: with zero room lines the
  // aggregate yields one NULL-summed row -> 0, never an empty set (which
  // would 1093-error the UPDATE).
  await run(
    `UPDATE bookings
       SET adults       = IFNULL((SELECT SUM(br.adults)
                                    FROM booking_rooms br
                                    WHERE br.booking_id = ?), 0),
           children     = IFNULL((SELECT SUM(br.children)
                                    FROM booking_rooms br
                                    WHERE br.booking_id = ?), 0),
           total_rooms  = GREATEST(total_rooms,
             (SELECT COUNT(DISTINCT br.room_id)
                FROM booking_rooms br WHERE br.booking_id = ?)),
           total_guests = adults + children
     WHERE id = ?`,
    [bookingId, bookingId, bookingId, bookingId],
  );
};

// Keep the bookings row's money rollups in sync with its room lines.
// booking_rooms stays pre-tax (the no-double-tax invariant); this persists
// the inclusive totals so balance_amount / total_amount stop reading 0.
const recomputeBookingTotals = async (bookingId, run = query) => {
  const rows = await run(
    `SELECT
       COALESCE(SUM(total), 0) AS preTax,
       COALESCE(SUM(total * (1 + COALESCE(NULLIF(gst_percent, 0), 5) / 100)), 0) AS inclTax
     FROM booking_rooms
     WHERE booking_id = ?`,
    [bookingId],
  );
  const preTax = Number(rows[0]?.preTax || 0);
  const inclTax = Number(rows[0]?.inclTax || 0);
  // MySQL evaluates SET left to right, so the later columns see the new
  // subtotal/total_amount within this same statement.
  // HAG-45 B1/B8: the balance the invoice (print) consumer reads is the amount
  // still owed — the discounted payable total minus what's advanced. Netting
  // discount_amount here keeps an unpaid invoice from printing a 0/under balance
  // and keeps balance consistent with getFullBooking's remaining.
  await run(
    `UPDATE bookings
       SET subtotal = ?,
           total_amount = ?,
           tax_amount = GREATEST(total_amount - subtotal, 0),
           balance_amount = ${stay.balance}
     WHERE id = ?`,
    [preTax, inclTax, bookingId],
  );
  // Keep the pax/room-count rollups on the same footing (HAG-45 B7).
  await syncBookingPaxRollup(bookingId, run);
};

const resolveGuestName = `COALESCE(NULLIF(brg.guest_name, ''), NULLIF(pg.guest_name, ''), '')`;

// v4 stores statuses as snake_case enums ('checked_in', 'checked_out'); legacy
// code compared against display strings. Normalise either form to a token.
const normalizeStatus = (status) =>
  String(status || "")
    .toLowerCase()
    .replace(/[_\s]+/g, "");

const isCheckedIn = (status) => normalizeStatus(status) === "checkedin";
const isCheckedOut = (status) => normalizeStatus(status) === "checkedout";

const getBookingSummaryById = async (id, run=query) => {
  const rows = await run(
    `
      SELECT
        b.id AS bookingId,
        b.booking_code AS bookingCode,
        b.booking_code,
        ${resolveGuestName} AS guest_name,
        pg.mobile,
        pg.guest_email,
        DATE_FORMAT(b.check_in, '%Y-%m-%d') AS check_in,
        DATE_FORMAT(b.check_out, '%Y-%m-%d') AS check_out,
        b.status AS booking_status,
        b.cancellation_reason AS cancel_reason,
        NULL AS company_name,
        rms.rooms
      FROM bookings b
      ${primaryGuestJoin}
      ${roomGuestJoin}
      ${roomsJoin}
      WHERE b.id = ?
      LIMIT 1
    `,
    [id],
  );

  return rows[0] || null;
};

const getBookingWizardDataById = async (id) => {
  const [sourceRows, guestRows, specialRequestRows, roomRows, paymentRows] = await Promise.all([
      query(
        `
          SELECT b.id AS bookingId,
                 b.booking_code AS bookingCode,
                 b.status AS booking_status, b.discount_amount, ${stay.due("b")} AS outstanding,
                 DATE_FORMAT(b.check_in, '%Y-%m-%d') AS check_in,
                 DATE_FORMAT(b.check_out, '%Y-%m-%d') AS check_out,
                 b.special_requests,
                 b.cancellation_reason,
                 bs.name AS source_name,
                 bs.type AS source_type,
                 ${resolveGuestName} AS guest_name,
                 pg.mobile,
                 pg.guest_email,
                 pg.address,
                 pg.country,
                 pg.state,
                 pg.city,
                 pg.pincode
          FROM bookings b
          LEFT JOIN booking_sources bs ON bs.id = b.source_id
          ${primaryGuestJoin}
          ${roomGuestJoin}
          WHERE b.id = ?
          LIMIT 1
        `,
        [id],
      ),
      query(
        `
          SELECT TRIM(CONCAT(COALESCE(gp.first_name, ''), ' ', COALESCE(gp.last_name, ''))) AS guestName,
                 gp.phone AS mobile,
                 gp.email AS guest_email,
                 gp.address_line1 AS address,
                 gp.country, gp.state, gp.city, gp.pincode
          FROM booking_guests bg
          LEFT JOIN guest_profiles gp ON gp.id = bg.guest_profile_id
          WHERE bg.booking_id = ?
          ORDER BY bg.is_primary DESC, bg.id ASC
          LIMIT 1
        `,
        [id],
      ),
      query(
        "SELECT * FROM special_requests WHERE booking_id = ? ORDER BY id DESC LIMIT 1",
        [id],
      ),
      query(
        `
          SELECT
            br.room_id,
            br.category_id AS roomTypeId,
            br.rate_per_night AS tariff,
            br.nights,
            br.room_charge,
            br.extra_charges,
            br.discount,
            br.total AS roomTotal,
            COALESCE(NULLIF(br.gst_percent, 0), 5) AS gstPercent,
            br.guest_name AS booking_room_guest,
            br.adults,
            br.children,
            br.notes,
            br.created_at,
            r.id AS roomId,
            r.room_number,
            rc.name AS roomTypeName,
            rc.unit_label AS unitLabel
          FROM booking_rooms br
          LEFT JOIN rooms r            ON r.id = br.room_id
          LEFT JOIN room_categories rc ON rc.id = br.category_id
          WHERE br.booking_id = ?
          ORDER BY br.id DESC
        `,
        [id],
      ),
      query(
        `
          SELECT p.*, pm.name AS payment_mode,
                 SUM(CASE WHEN p.payment_type='refund' THEN -p.amount ELSE p.amount END) OVER () AS netPaid
          FROM payments p
          LEFT JOIN payment_methods pm ON pm.id = p.payment_method_id
          WHERE p.booking_id = ? AND p.status='completed'
          ORDER BY p.id DESC
          LIMIT 1
        `,
        [id],
      ),
    ]);

  const booking = sourceRows[0] || null;
  const source = sourceRows[0] || null;
  const guestProfile = guestRows[0] || null;
  const specialRequest = specialRequestRows[0] || null;

  const guestName =
    (source && String(source.guest_name || "").trim()) ||
    (guestProfile && String(guestProfile.guestName || "").trim()) ||
    "";

  const advance = paymentRows[0] || null;

  const paxByRoom = {};
  roomRows.forEach((row) => {
    const key = String(row.room_number || "").trim();
    if (!key || paxByRoom[key]) return;
    paxByRoom[key] = {
      adults: Number(row.adults || 0),
      children: Number(row.children || 0),
      mealPlan: "EP",
    };
  });

  const roomTypeMap = {};
  const selectedRooms = {};
  const paxRooms = [];
  const roomTariff = roomRows.map((row) => {
    const roomNumber = String(row.room_number || "").trim();
    const roomTypeId = row.roomTypeId ? String(row.roomTypeId) : "unassigned";
    const roomTypeName = row.roomTypeName || `Room Type ${roomTypeId}`;

    roomTypeMap[roomTypeId] = roomTypeName;
    selectedRooms[roomTypeId] = [...(selectedRooms[roomTypeId] || []), roomNumber];

    paxRooms.push({
      name: roomNumber,
      roomTypeId,
      roomTypeName,
    });

    return {
      roomNo: roomNumber,
      roomType: roomTypeName,
      roomTypeId,
      quantity: 1,
      price: Number(row.room_charge || row.tariff || 0),
      nights: Number(row.nights || 1),
      gst: row.gstPercent,
      unitLabel: row.unitLabel || "PER NIGHT",
    };
  });

  const totalAmount = roomTariff.reduce((sum, row) => {
    const base = Number(row.price || 0) * Number(row.quantity || 0) * row.nights;
    return sum + base + (base * Number(row.gst || 0)) / 100;
  }, 0);

  const paidAmount = Number(advance?.netPaid || 0);
  const discountAmount = Number(source?.discount_amount || 0);

  return {
    bookingId: source?.bookingId || Number(id),
    bookingCode: source?.bookingCode || "",
    guest: booking
      ? {
          agentBooking: false,
          bookingPoint: "",
          mobile: (guestProfile && guestProfile.mobile) || (source && source.mobile) || "",
          guestName,
          guestEmail: (guestProfile && guestProfile.guest_email) || (source && source.guest_email) || "",
          checkIn: booking.check_in || "",
          checkOut: booking.check_out || "",
          arrival: "12:00",
          departure: "10:00",
          bookingStatus: (source && source.booking_status) || "Pending",
        }
      : {
          agentBooking: false,
          bookingPoint: "",
          mobile: (guestProfile && guestProfile.mobile) || "",
          guestName,
          guestEmail: (guestProfile && guestProfile.guest_email) || "",
          checkIn: "",
          checkOut: "",
          arrival: "12:00",
          departure: "10:00",
          bookingStatus: "Pending",
        },
    otherBooking: {
      bookingType: "",
      bookingSource: (source && source.source_name) || "",
      bookingSourceType: (source && source.source_type) || "",
      bookingReference: "",
      address: (guestProfile && guestProfile.address) || (source && source.address) || "",
      country: (guestProfile && guestProfile.country) || (source && source.country) || "",
      state: (guestProfile && guestProfile.state) || (source && source.state) || "",
      city: (guestProfile && guestProfile.city) || (source && source.city) || "",
      pincode: (guestProfile && guestProfile.pincode) || (source && source.pincode) || "",
    },
    reference: {
      guestType: "",
      guestNotes: specialRequest ? specialRequest.description || "" : "",
      internalNotes: "",
    },
    company: {
      companyName: "Direct Booking",
      gst: "",
    },
    roomSelection: {
      selectedRooms,
      roomTypeMap,
    },
    pax: {
      rooms: paxRooms,
      paxData: paxByRoom,
    },
    roomTariff: {
      rows: roomTariff,
      totalAmount,
    },
    advance: {
      paidAmount,
      discountAmount,
      paymentMode: advance?.payment_mode || "Cash",
      notes: advance?.reference_no || "",
      totalAmount,
      remainingAmount: Number(source?.outstanding ?? Math.max(totalAmount - paidAmount - discountAmount, 0)),
    },
  };
};

const updateRoomsForBooking = async (booking, nextStatus) => {
  const roomNumbers = String(booking?.rooms || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

  for (const roomNumber of roomNumbers) {
    if (nextStatus === "Checked In") {
      await roomInventoryModel.updateRoomOperationalState({
        roomNumber,
        guestName: booking.guest_name || null,
        status: "Occupied",
        checkIn: booking.check_in || null,
        checkOut: booking.check_out || null,
      });
      continue;
    }

    await roomInventoryModel.updateRoomOperationalState({
      roomNumber,
      guestName: null,
      status: "Cleaning",
      checkIn: null,
      checkOut: null,
    });
  }
};

// ─── ID proof helpers ─────────────────────────────────────────────────────────
// guest_identifications.id_type is ENUM('aadhaar','passport','driving_license',
// 'voter_id','other'), but the New Booking form presents human labels
// (BookingFlow.jsx ID_PROOF_TYPE_OPTIONS: "Aadhar Card", "Voter ID", ...).
// On this non-strict server MySQL silently coerces an unrecognised enum value
// to '' rather than erroring, which is exactly why the ID Proof used to come
// back blank. Map the label onto its enum member, storing the original label
// separately so the UI can keep showing what the user picked.
const mapIdProofLabelToEnum = (label) => {
  const key = String(label || "")
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, "");

  if (!key) return "other";
  if (["aadhar", "aadharcard", "aadharnumber", "adhaar", "adharcard", "uid", "uidai"].includes(key))
    return "aadhaar";
  if (["passport", "passportnumber"].includes(key)) return "passport";
  if (["drivinglicense", "drivinglicence", "dl", "dlno", "dlc"].includes(key))
    return "driving_license";
  if (["voterid", "voter", "voteridcard", "electioncard", "epic"].includes(key)) return "voter_id";
  if (["pan", "pancard", "pannumber"].includes(key)) return "other";
  return "other";
};

exports.createGuest = atomicWrite(async (req, res, {query,conn,booking:locked,afterCommit}) => {
  const bookedBy =
    (req.user && (req.user.name || req.user.email)) ||
    (req.body && (req.body.bookedBy || req.body.booked_by)) ||
    "";

  const body = req.body || {};
  if (!body.guestName && !body.guest_name && !body.phone) {
    return res.status(400).json({ message: "guestName, guest_name or phone is required" });
  }
  if (!body.checkIn && !body.check_in) {
    return res.status(400).json({ message: "checkIn is required" });
  }

  try {
    const body = req.body || {};
    const statusMap = {
      cancelled: "cancelled",
      "checked in": "checked_in",
      checked_in: "checked_in",
      "checked out": "checked_out",
      checked_out: "checked_out",
      confirmed: "confirmed",
      inquiry: "inquiry",
      reserved: "reserved",
    };
    const status =
      statusMap[String(body.bookingStatus || "").trim().toLowerCase()] || "confirmed";

    if (status === "checked_out") return res.status(400).json({message:"Use checkout after settlement"});

    // HAG-32: the create path had no room-overlap guard — only the edit paths
    // (updateTariff / updateFullBooking) checked validateRoomAvailability, so
    // a force-save, retry, second tab or a room that fills up between page-
    // open and save slipped a second confirmed row into All Bookings.
    // Mirror updateTariff's 409 shape so the FE's existing conflict handling
    // already covers it. Occupancy basis is the model's (status NOT IN
    // 'checked_out','cancelled'); distinct rooms / dates are unaffected.
    const guardRoom = String(body.roomNumber || "").trim();
    const guardCheckIn = body.checkIn || body.check_in || null;
    const guardCheckOut = body.checkOut || body.check_out || null;
    if (guardRoom) {
      const rooms = await query("SELECT id FROM rooms WHERE room_number=? FOR UPDATE",[guardRoom]);
      if (!rooms.length) return res.status(400).json({message:"Room not found"});
    }
    if (guardRoom && guardCheckIn && guardCheckOut) {
      const roomInventoryModel = require("../models/hotelRoomInventoryModel");
      const overlap = await roomInventoryModel.validateRoomAvailability({
        roomNumbers: [guardRoom],
        checkIn: toDateOnly(guardCheckIn),
        checkOut: toDateOnly(guardCheckOut),
      },query);
      if (!overlap.available && overlap.conflicts.length) {
        const conflict = overlap.conflicts[0];
        return res.status(409).json({
          message: `Room ${conflict.roomNumber} is already occupied from ${toDateOnly(conflict.check_in)} to ${toDateOnly(conflict.check_out)} by ${conflict.guest_name || "another guest"}. This room is not available for the selected dates.`,
          conflict: conflict,
        });
      }
    }

    // HAG-34 (secondary finding S-34-1): the suffix used to be randomBytes(2)
    // — 4 hex chars, a 65536 same-day space, so a heavy create run (the
    // `npm test` chain creates hundreds of same-day bookings) hit UNIQUE
    // booking_code collisions and the create transiently 500'd. 8 hex chars
    // (2^32) removes the birthday risk; no consumer parses the suffix.
    const bookingCode = `BK-${new Date().toISOString().slice(0, 10).replaceAll("-", "")}-${crypto
      .randomBytes(4)
      .toString("hex")
      .toUpperCase()}`;

    const [bookingResult] = await conn.query(
      `INSERT INTO bookings
         (booking_code, status, check_in, check_out, adults, children, total_rooms, total_guests, special_requests, created_by)
       VALUES (?, ?, ?, ?, ?, 0, 1, ?, ?, ?)`,
      [
        bookingCode,
        status,
        body.checkIn || null,
        body.checkOut || null,
        Number(body.adults || body.pax || 1),
        Number(body.adults || body.pax || 1),
        body.specialRequests || body.special_requests || null,
        req.user?.id || null,
      ],
    );

    const bookingId = bookingResult.insertId;

    // Guest identity lives in guest_profiles in v4; phone is required.
    const fullName = String(body.guestName || body.guest_name || "").trim();
    const [firstName, ...restName] = fullName.split(/\s+/);
    const lastName = restName.join(" ") || null;
    const mobile = String(body.mobile || body.phone || "").trim();

    if (firstName || mobile) {
      // HAG-39 (C): match-or-create by phone. A repeat guest used to get a
      // FRESH guest_profiles row on every booking, so per-person stats were
      // split across duplicate rows. When a phone is present and a profile
      // already exists, reuse it (no history rewrite); otherwise insert as
      // before. History is deliberately not touched — only future creates
      // dedupe.
      let profileId;
      if (mobile) {
        const [existing] = await conn.query(
          `SELECT id FROM guest_profiles WHERE phone = ? ORDER BY id LIMIT 1`,
          [mobile],
        );
        profileId = existing && existing[0] ? Number(existing[0].id) : null;
      }
      if (!profileId) {
        // HAG-41 D2: phone is NOT NULL (no default) on this schema, so a
        // phone-less walk-in must store '' — the "no phone" sentinel the
        // guest-profile surfaces treat as phone-less (NULLIF(TRIM(phone),'')
        // IS NULL). Inserting NULL here crashed the whole create with
        // ER_BAD_NULL_ERROR, which is exactly why phone-only walk-ins
        // (stay living in booking_rooms.guest_name) never had a profile row.
        const [guestResult] = await conn.query(
          `INSERT INTO guest_profiles (first_name, last_name, email, phone)
           VALUES (?, ?, ?, ?)`,
          [firstName || "Guest", lastName, body.guestEmail || body.email || null, mobile || ""],
        );
        profileId = guestResult.insertId;
      }
      await conn.query(
        `INSERT INTO booking_guests (booking_id, guest_profile_id, is_primary, first_name, last_name)
         VALUES (?, ?, 1, ?, ?)`,
        [bookingId, profileId, firstName || "Guest", lastName],
      );

      // ID proof / ID number. The frontend sends these as `idProofType` and
      // `idProofNumber` (BookingFlow.jsx) and displays them back from
      // `id_proof_type` / `id_proof_number` on /hotel/full-booking/:id.
      // Nothing in this controller used to read them, so the values were
      // dropped on the floor at insert time and the Guest Information panel
      // always rendered "-" no matter what the user typed.
      //
      // The UI offers human-readable labels ("Aadhar Card", "Voter ID"), but
      // guest_identifications.id_type is an ENUM of
      // ('aadhaar','passport','driving_license','voter_id','other'). MySQL
      // silently coerces an unknown enum value to '' on this non-strict
      // server, which is how the ID proof used to come back blank — so the
      // label is mapped to its enum member here and the original label is
      // what the frontend already shows.
      const idProofLabel = String(
        body.idProofType || body.id_proof_type || body.idProof || "",
      ).trim();
      const idProofNumber = String(
        body.idProofNumber || body.id_proof_number || body.idNumber || "",
      ).trim();

      if (idProofNumber || idProofLabel) {
        const idType = mapIdProofLabelToEnum(idProofLabel);
        await conn.query(
          `INSERT INTO guest_identifications
             (booking_id, guest_profile_id, id_type, id_number)
           VALUES (?, ?, ?, ?)`,
          [
            bookingId,
            profileId,
            idType,
            idProofNumber || null,
          ],
        );
      }
    }

    // v4: also persist the room the user selected so booking_rooms, and
    // therefore the invoice, has the room line. Without this the invoice
    // shows an empty room_no and no line items — the room is booked but
    // the booking_rooms row is never written by createGuest.
    if (body.roomNumber) {
      // `query` unwraps mysql2's [rows, fields] tuple; a bare `await db.query`
      // would leave roomRows holding the OkPacket/tuple instead of the rows.
      const roomRows = await query(
        `SELECT r.id AS room_id, r.category_id
         FROM rooms r
         WHERE CAST(r.room_number AS CHAR) = CAST(? AS CHAR)
         LIMIT 1`,
        [String(body.roomNumber).trim()],
      );
      if (roomRows[0]) {
        const tariff = Number(body.tariff || body.price || body.roomCharge || 0);
        const nights = (() => {
          const ci = new Date(body.checkIn);
          const co = new Date(body.checkOut);
          return Math.max(1, Math.round((co - ci) / (1000 * 60 * 60 * 24)));
        })();
        const total = tariff * nights;
        await query(
          `INSERT INTO booking_rooms
             (booking_id, room_id, category_id, rate_per_night, nights, room_charge, total, guest_name)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            bookingId,
            roomRows[0].room_id,
            roomRows[0].category_id,
            tariff,
            nights,
            total,
            total,
            fullName || null,
          ],
        );
      }
    }

    await recomputeBookingTotals(bookingId,query);

    const result = { insertId: bookingId, bookingCode };

    // Auto-send booking confirmation WhatsApp to customer + admin
    if (bookingId) {
      afterCommit(async () => {
        try {
          const InvoiceModel = require("../models/InvoiceModel");
          const invoice = await InvoiceModel.generateCustomerInvoice(bookingId);
          if (!invoice) return;

          const guestName = invoice.customerName || "Valued Guest";
          const bookingNo = invoice.bookingCode || `#${bookingId}`;
          const fmtDate = (d) => {
            if (!d) return "—";
            const s = String(d);
            if (/^\d{2}\/\d{2}\/\d{4}$/.test(s)) return s;
            const dt = new Date(s);
            if (isNaN(dt)) return s;
            return `${String(dt.getDate()).padStart(2, "0")}/${String(dt.getMonth() + 1).padStart(2, "0")}/${dt.getFullYear()}`;
          };
          const checkIn = fmtDate(invoice.checkIn);
          const checkOut = fmtDate(invoice.checkOut);
          const bookingDate = fmtDate(new Date());

          // Pull room type names from the v4 booking_rooms / room_categories —
          // the invoice model doesn't carry roomCategory / roomType, so we join directly.
          const roomTypeRows = await new Promise((resolve, reject) => {
            db.query(
              `
                SELECT DISTINCT rc.name AS roomTypeName
                FROM booking_rooms br
                LEFT JOIN room_categories rc ON rc.id = br.category_id
                WHERE br.booking_id = ?
                  AND rc.name IS NOT NULL
              `,
              [bookingId],
              (err, rows) => (err ? reject(err) : resolve(rows)),
            );
          });
          const roomTypeList = roomTypeRows.map((r) => r.roomTypeName);
          const roomType =
            roomTypeList.length > 0
              ? roomTypeList.join(", ")
              : "—";
          const roomNumbers = String(invoice.roomNumber || "").trim();
          const total = Number(invoice.totalAmount || 0);

          // Compute total same way the frontend does (getFullBooking):
          // tariff * qty * nights + GST per night * nights
          let swTotal = total;
          let advanceAmount = 0;
          try {
            const guestRow = await new Promise((resolve, reject) => {
              db.query(
                "SELECT check_in, check_out FROM bookings WHERE id = ? LIMIT 1",
                [bookingId],
                (err, rows) => (err ? reject(err) : resolve(rows)),
              );
            });
            const nights =
              guestRow[0]?.check_in && guestRow[0]?.check_out
                ? Math.max(
                    Math.round(
                      (new Date(guestRow[0].check_out) - new Date(guestRow[0].check_in)) /
                        (1000 * 60 * 60 * 24),
                    ),
                    1,
                  )
                : 1;
            const tariffRows = await new Promise((resolve, reject) => {
              db.query(
                // Legacy rows stored before the column defaulted the rate to 0;
                // room rent bills at 5%, so a NULL/0 reads back as 5.
                "SELECT rate_per_night AS tariff, COALESCE(NULLIF(gst_percent, 0), 5) AS gst, 1 AS quantity FROM booking_rooms WHERE booking_id = ?",
                [bookingId],
                (err, rows) => (err ? reject(err) : resolve(rows)),
              );
            });
            if (tariffRows.length) {
              swTotal = tariffRows.reduce((sum, r) => {
                const base = Number(r.tariff || 0) * Number(r.quantity || 1);
                const gstAmt = (base * Number(r.gst || 0)) / 100;
                return sum + (base + gstAmt) * nights;
              }, 0);
            }
          } catch { /* keep invoice total as fallback */ }

          try {
            const advanceRows = await new Promise((resolve, reject) => {
              db.query(
                "SELECT COALESCE(SUM(CASE WHEN payment_type='refund' THEN -amount ELSE amount END),0) AS amount FROM payments WHERE booking_id = ? AND status = 'completed'",
                [bookingId],
                (err, rows) => (err ? reject(err) : resolve(rows)),
              );
            });
            if (advanceRows.length) advanceAmount = Number(advanceRows[0].amount || 0);
          } catch { /* ignore */ }

          // Fallback: if invoice total is 0/missing, use advance amount as minimum
          const effectiveTotal = swTotal > 0 ? swTotal : Math.max(total, advanceAmount || 0);
          const balance = Math.max(effectiveTotal - advanceAmount, 0);
          const formattedAdvance = advanceAmount > 0 ? `₹ ${advanceAmount.toFixed(0)}` : "₹ 0";
          const formattedBalance = balance > 0 ? `₹ ${balance.toFixed(0)}` : "₹ 0";
          const formattedTotal = effectiveTotal > 0 ? `₹ ${effectiveTotal.toFixed(0)}` : "—";
          const priceDisplay = effectiveTotal > 0 ? `₹ ${effectiveTotal.toFixed(0)} Par Day` : "—";
          const confirmedByName = bookedBy || "";
          const rawBookingType = req.body?.bookingType || invoice.bookingType || "";
          const bookingTypeMap = { "walk-in": "Walk-in", via: "Via", online: "Online" };
          const bookingTypeStr = bookingTypeMap[rawBookingType.trim().toLowerCase()] || rawBookingType || "Walk-in";

          const resort = await resortProfiles.forPrint();
          const customerMessage =
            `🏨 *${resort.name}*\n` +
            `📍 ${resort.address}\n\n` +
            `✅ *BOOKING CONFIRMED*\n\n` +
            `Dear *${guestName}*,\n` +
            `Thank you for choosing ${resort.name}. Your booking has been confirmed.\n\n` +
            `📋 *Booking Details:*\n` +
            `• Booking No: *${bookingNo}*\n` +
            `• Booking Date: *${bookingDate}*\n` +
            `• Guest Name: ${guestName}\n` +
            `• Mobile: ${invoice.phone || "—"}\n` +
            `• Booking Confirmed By: *${confirmedByName}*\n\n` +
            `🏠 *Room Details:*\n` +
            `• Room Type: *${roomType}*\n` +
            `• Booking Type: ${bookingTypeStr || "Walk-in"}\n\n` +
            `📅 *Stay Details:*\n` +
            `• Check-In Date: *${checkIn}*\n` +
            `• Check-In Time: ${invoice.arrival || "12:00"}\n` +
            `• Check-Out Date: *${checkOut}*\n` +
            `• Check-Out Time: ${invoice.departure || "11:00"}\n\n` +
            `💰 *Payment Summary:*\n` +
            `• Total Amount: *${formattedTotal}*\n` +
            `• Advance Paid: *${formattedAdvance}*\n` +
            `• Balance Due: *${formattedBalance}*\n\n` +
            `📌 *Important Notes:*\n` +
            `• Your room number will be assigned at check-in.\n` +
            `• Please carry a valid ID proof at the time of check-in.\n` +
            `• Balance (if any) to be paid at check-in.\n\n` +
            `For any queries, please contact us.\n\n` +
            `Warm regards,\n` +
            `*${resort.name}*\n` +
            `📞 ${resort.phone}`;

          const adminMessage =
            `✅ *New Booking Confirmed*\n\n` +
            `Booking No: ${bookingNo}\n` +
            `Booking Date: ${bookingDate}\n` +
            `Guest: ${guestName}\n` +
            `Phone: ${invoice.phone || "—"}\n` +
            `Room: ${roomType}\n` +
            `Rooms: ${invoice.noOfRooms || 1}\n` +
            `Confirmed By: ${confirmedByName}\n` +
            `Check-in: ${checkIn} at ${invoice.arrival || "12:00"}\n` +
            `Check-out: ${checkOut} at ${invoice.departure || "12:00"}\n` +
            `Total: ${formattedTotal}\n` +
            `Advance: ${formattedAdvance}\n` +
            `Balance: ${formattedBalance}`;

          const customerNumber = invoice.phone || invoice.mobileNumber || "";
          let adminNumber = "";
          try {
            // `register` is the money ledger, not a user table — the old query
            // "FROM register WHERE role='admin'" always errored and was
            // silently ignored. The real admin phone lives in users/roles.
            const adminRows = await new Promise((resolve, reject) => {
              db.query(
                `SELECT u.phone
                 FROM users u
                 LEFT JOIN roles r ON r.id = u.role_id
                 WHERE LOWER(IFNULL(r.name, '')) = 'admin'
                   AND u.phone IS NOT NULL AND TRIM(u.phone) <> ''
                 ORDER BY u.id ASC LIMIT 1`,
                (err, rows) => (err ? reject(err) : resolve(rows)),
              );
            });
            adminNumber = adminRows?.[0]?.phone || "";
          } catch { /* ignore */ }
          if (!adminNumber) {
            adminNumber = process.env.ADMIN_WHATSAPP_NUMBER || "";
          }

          // Text-only confirmation (no PDF/invoice attachment), per the
          // resort's requirement: just the booking confirmation message.
          const customerResult = customerNumber
            ? await WhatsAppService.sendWhatsAppMessage({ number: customerNumber, message: customerMessage })
            : { ok: false, skipped: true, reason: "No customer phone number" };
          const adminResult = adminNumber
            ? await WhatsAppService.sendWhatsAppMessage({ number: adminNumber, message: adminMessage })
            : { ok: false, skipped: true, reason: "Admin number not configured" };
          console.log(
            `[auto-confirm] booking ${bookingId} — customer ${customerResult.ok ? "sent" : customerResult.skipped ? "skipped (" + (customerResult.reason || "no number") + ")" : "FAILED (" + (customerResult.error || customerResult.statusCode || "gateway") + ")"}` +
            `, admin ${adminResult.ok ? "sent" : adminResult.skipped ? "skipped (" + (adminResult.reason || "not configured") + ")" : "FAILED (" + (adminResult.error || adminResult.statusCode || "gateway") + ")"}`,
          );
        } catch (autoErr) {
          console.error("[auto-confirm] failed for booking", bookingId, autoErr.message || autoErr);
        }
      });
    }

    res.json({
      message: "Guest Created",
      bookingId,
      bookingCode: result.bookingCode,
    });
  } catch (err) {
    console.error("[createGuest] DB error:", err);
    res.status(500).json({
      message: "Guest creation failed",
      error: "Internal server error",
      code: err.code,
      sqlState: err.sqlState,
      errno: err.errno,
    });
  }
});

exports.updateOtherBooking = async (req, res) => {
  const data = {
    guest_id: req.params.id,
    booking_id: req.params.id,
    ...req.body,
  };

  try {
    // v4: booking source / type map onto booking_sources, and the address onto
    // the primary guest profile. There is no other_booking table any more.
    const sourceName = String(data.booking_source || data.booking_type || "").trim();
    if (sourceName) {
      const existingSource = await query(
        "SELECT id FROM booking_sources WHERE name = ? LIMIT 1",
        [sourceName],
      );
      let sourceId = existingSource[0]?.id;
      if (!sourceId) {
        const [inserted] = await db.query(
          "INSERT INTO booking_sources (name, type, is_active) VALUES (?, 'other', 1)",
          [sourceName],
        );
        sourceId = inserted.insertId;
      }
      if (sourceId) {
        await query("UPDATE bookings SET source_id = ? WHERE id = ?", [sourceId, data.booking_id]);
      }
    }

    if (data.address || data.city || data.state || data.pincode || data.country) {
      await query(
        `
          UPDATE guest_profiles gp
          JOIN booking_guests bg ON bg.guest_profile_id = gp.id
          SET gp.address_line1 = COALESCE(?, gp.address_line1),
              gp.city          = COALESCE(?, gp.city),
              gp.state         = COALESCE(?, gp.state),
              gp.pincode       = COALESCE(?, gp.pincode),
              gp.country       = COALESCE(?, gp.country)
          WHERE bg.booking_id = ?
            AND bg.is_primary = 1
        `,
        [
          data.address || null,
          data.city || null,
          data.state || null,
          data.pincode || null,
          data.country || null,
          data.booking_id,
        ],
      );
    }

    res.json({ message: "Other Booking Saved" });
  } catch (err) {
    if (process.env.NODE_ENV !== "test") {
      console.error("Other booking save failed:", err);
    }
    res.status(500).json({ message: "Other booking failed" });
  }
};

exports.updateReference = async (req, res) => {
  const data = { booking_id: req.params.id, ...req.body };

  try {
    // v4: reference free-text is stored as a special_requests note.
    const noteText =
      [data.guest_notes, data.internal_notes].filter(Boolean).join("\n") || null;
    const existing = await query(
      "SELECT id FROM special_requests WHERE booking_id = ? ORDER BY id DESC LIMIT 1",
      [data.booking_id],
    );

    if (existing.length) {
      await query("UPDATE special_requests SET description = ? WHERE id = ?", [
        noteText,
        existing[0].id,
      ]);
    } else if (noteText) {
      await query(
        "INSERT INTO special_requests (booking_id, request_type, description, status) VALUES (?, 'other', ?, 'pending')",
        [data.booking_id, noteText],
      );
    }

    res.json({ message: "Reference Saved" });
  } catch (err) {
    res.status(500).json({ message: "Reference save failed" });
  }
};

exports.updateCompany = async (req, res) => {
  const data = { booking_id: req.params.id, ...req.body };

  if (!data.companyName && !data.company_name) {
    return res.status(400).json({
      message: "Company name is required",
    });
  }

  try {
    // v4 dropped the `companies` table. Preserve the value by registering the
    // company as a booking source and keeping the address on the guest profile.
    const companyName = data.companyName || data.company_name || "Direct Booking";

    const existingSource = await query(
      "SELECT id FROM booking_sources WHERE name = ? LIMIT 1",
      [companyName],
    );
    let sourceId = existingSource[0]?.id;
    if (!sourceId) {
      const [inserted] = await db.query(
        "INSERT INTO booking_sources (name, type, is_active) VALUES (?, 'corporate', 1)",
        [companyName],
      );
      sourceId = inserted.insertId;
    }

    if (sourceId) {
      await query("UPDATE bookings SET source_id = ? WHERE id = ?", [sourceId, data.booking_id]);
    }

    await query(
      `UPDATE guest_profiles gp JOIN booking_guests bg ON bg.guest_profile_id = gp.id
       SET gp.company_name = ?, gp.company_gst = ?
       WHERE bg.booking_id = ? AND bg.is_primary = 1`,
      [companyName === "Direct Booking" ? null : companyName, data.gst || data.company_gst || null, data.booking_id],
    );

    if (data.address || data.city || data.state || data.pincode || data.country) {
      await query(
        `
          UPDATE guest_profiles gp
          JOIN booking_guests bg ON bg.guest_profile_id = gp.id
          SET gp.address_line1 = COALESCE(?, gp.address_line1),
              gp.city          = COALESCE(?, gp.city),
              gp.state         = COALESCE(?, gp.state),
              gp.pincode       = COALESCE(?, gp.pincode),
              gp.country       = COALESCE(?, gp.country)
          WHERE bg.booking_id = ?
            AND bg.is_primary = 1
        `,
        [
          data.address || null,
          data.city || null,
          data.state || null,
          data.pincode || null,
          data.country || null,
          data.booking_id,
        ],
      );
    }

    res.json({
      message: "Company Added",
      id: sourceId || null,
    });
  } catch (err) {
    if (process.env.NODE_ENV !== "test") {
      console.error("Company save failed:", err);
    }

    res.status(500).json({
      message: "Company save failed",
      error: "Internal server error",
    });
  }
};

exports.updatePax = async (req, res) => {
  const data = { booking_id: req.params.id, ...req.body };
  const bookingId = Number(req.params.id);
  const roomNumber = String(data.room_number || data.roomNumber || "").trim();

  try {
    // v4: pax counts live on booking_rooms (adults / children).
    if (!roomNumber) {
      return res.status(400).json({ message: "Room number required" });
    }

    const roomRows = await query(
      "SELECT id FROM rooms WHERE CAST(room_number AS CHAR) = CAST(? AS CHAR) LIMIT 1",
      [roomNumber],
    );
    const roomId = roomRows[0]?.id;
    if (!roomId) {
      return res.status(404).json({ message: `Room ${roomNumber} not found in inventory` });
    }

    // `guestCapacity` is the form field ("Adults + Children"). When the caller
    // only supplies that (as the New Booking flow does), split it across the
    // booking's rooms so a 4-person booking over 2 rooms records 2 adults each
    // instead of silently defaulting every line to 1.
    const roomCountRow = await query(
      "SELECT COUNT(*) AS n FROM booking_rooms WHERE booking_id = ?",
      [bookingId],
    );
    const roomCount = Number(roomCountRow[0]?.n || 0) || 1;

    const hasExplicitCounts =
      data.adults !== undefined && data.adults !== null && data.adults !== "";
    const capacity = Number(data.guestCapacity);
    const adults = hasExplicitCounts
      ? Number(data.adults) || 1
      : Number.isFinite(capacity) && capacity > 0
        ? Math.max(1, Math.floor(capacity / roomCount))
        : 1;
    const children = Number(data.children || 0);

    const updated = await query(
      `UPDATE booking_rooms SET adults = ?, children = ?
       WHERE booking_id = ? AND room_id = ?`,
      [adults, children, bookingId, roomId],
    );

    // HAG-34 E4: the booking form's Owner field had no column to land in —
    // updatePax silently dropped it, so the edit screen always re-opened blank
    // even though the user typed a value. Persist it onto the primary guest
    // profile's owner_name. COALESCE-guarded and only run when a real string is
    // present, so an empty/absent owner never clears a stored value. This runs
    // before the room-line match check so it is upsert-safe and independent of
    // whether the specific room row resolves.
    const ownerName = String(data.owner ?? data.owner_name ?? "").trim();
    if (ownerName) {
      await query(
        `
          UPDATE guest_profiles gp
          JOIN booking_guests bg ON bg.guest_profile_id = gp.id
          SET gp.owner_name = COALESCE(?, gp.owner_name)
          WHERE bg.booking_id = ?
            AND bg.is_primary = 1
        `,
        [ownerName, bookingId],
      );
    }

    if (!updated.affectedRows) {
      return res.status(404).json({ message: "No room line found for this booking" });
    }

    res.json({ message: "Pax Added" });
  } catch (err) {
    if (process.env.NODE_ENV !== "test") {
      console.error("updatePax failed:", err);
    }
    res.status(500).json({ message: "Pax save failed" });
  }
};

exports.updateTariff = async (req, res) => {
  const data = { booking_id: req.params.id, ...req.body };
  const bookingId = Number(req.params.id);
  const roomNumber = String(data.room_number || data.roomNumber || "").trim();

  if (!roomNumber) {
    return res.status(400).json({ message: "Room number required" });
  }

  try {
    // OVERLAP CHECK: prevent double-booking the same room for overlapping dates.
    const guestRows = await query(
      "SELECT check_in, check_out FROM bookings WHERE id = ? LIMIT 1",
      [bookingId],
    );

    if (guestRows.length && guestRows[0].check_in && guestRows[0].check_out) {
      const checkIn = toDateOnly(guestRows[0].check_in);
      const checkOut = toDateOnly(guestRows[0].check_out);

      if (checkIn && checkOut) {
        const roomInventoryModel = require("../models/hotelRoomInventoryModel");
        const overlap = await roomInventoryModel.validateRoomAvailability({
          roomNumbers: [roomNumber],
          checkIn,
          checkOut,
          excludeBookingId: bookingId,
        });

        if (!overlap.available && overlap.conflicts.length) {
          const conflict = overlap.conflicts[0];
          return res.status(409).json({
            message: `Room ${conflict.roomNumber} is already occupied from ${toDateOnly(conflict.check_in)} to ${toDateOnly(conflict.check_out)} by ${conflict.guest_name || "another guest"}. This room is not available for the selected dates.`,
            conflict: conflict,
          });
        }
      }
    }

    // v4: room lines live in booking_rooms. Resolve the room + its category,
    // then upsert the line for this booking/room.
    const roomRows = await query(
      "SELECT r.id AS room_id, r.category_id FROM rooms r WHERE CAST(r.room_number AS CHAR) = CAST(? AS CHAR) LIMIT 1",
      [roomNumber],
    );

    const resolvedRoom = roomRows[0] || null;
    if (!resolvedRoom) {
      return res.status(404).json({ message: `Room ${roomNumber} not found in inventory` });
    }

    const tariff = Number(data.tariff || data.price || 0);
    const total = Number(data.total || 0) || tariff;
    // The booking form's "Room & Tariff Details" section sends gstPercent per
    // row; it used to be dropped here, so a room saved at 5% GST read back
    // as 0 on edit. Persist it so the entered rate survives a save/reload.
    const gstPercent = Number(data.gstPercent ?? data.gst ?? 0);
    const existingRoomLine = await query(
      "SELECT id FROM booking_rooms WHERE booking_id = ? AND room_id = ? LIMIT 1",
      [bookingId, resolvedRoom.room_id],
    );

    if (existingRoomLine.length) {
      await query(
        `UPDATE booking_rooms
         SET rate_per_night = ?, total = ?, gst_percent = ?
         WHERE id = ?`,
        [tariff, total, gstPercent, existingRoomLine[0].id],
      );
    } else {
      await query(
        `INSERT INTO booking_rooms
           (booking_id, room_id, category_id, rate_per_night, nights, room_charge, total, guest_name, gst_percent)
         VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?)`,
        [
          bookingId,
          resolvedRoom.room_id,
          resolvedRoom.category_id,
          tariff,
          tariff,
          total,
          data.guest_name || data.guestName || null,
          gstPercent,
        ],
      );
    }

    await recomputeBookingTotals(bookingId);

    res.json({ message: "Tariff Added" });
  } catch (error) {
    if (process.env.NODE_ENV !== "test") {
      console.error("updateTariff failed:", error);
    }
    res.status(500).json({ message: "Tariff save failed", error: "Internal server error" });
  }
};

// HAG-48 (additive): the /all-bookings row query extracted into a shared read
// so the consolidated restaurant payment-board endpoint can pull the same
// active-booking rows without a second HTTP call. getAllBookings below is
// unchanged in behavior — it just delegates to this.
exports.fetchAllBookingsRows = async () =>
  query(`
    SELECT
      b.id AS bookingId,
      b.booking_code AS bookingCode,
      ${resolveGuestName} AS guest_name,
      pg.mobile,
      pg.guest_email,
      DATE_FORMAT(b.check_in, '%Y-%m-%d') AS check_in,
      DATE_FORMAT(b.check_out, '%Y-%m-%d') AS check_out,
      b.status AS booking_status,
      pg.company_name,
      (SELECT name FROM booking_sources WHERE id = b.source_id) AS bookingType,
      COALESCE(bt.totalAmount, 0) AS totalAmount,
      IFNULL(pay.paidAmount, 0) AS paidAmount,
      COALESCE(b.discount_amount,0) AS discountAmount,
      IFNULL(pay.refundAmount, 0) AS refundAmount,
      COALESCE(NULLIF(pm.name, ''), 'Pending') AS paymentMode,
      (IFNULL(pay.paidAmount, 0) - IFNULL(pay.refundAmount, 0)) AS netPaid,
      ${stay.due("b")} AS remainingAmount,
      COALESCE(NULLIF(rms.rooms, ''), '') AS rooms,
      COALESCE(NULLIF(rms.rooms, ''), '') AS roomDetails
    FROM bookings b
    ${primaryGuestJoin}
    ${roomGuestJoin}
    ${roomsJoin}
    ${paymentsJoin}
    ${bookingRoomsTotalJoin}
    WHERE LOWER(IFNULL(b.status, 'confirmed')) NOT IN ('checked_out', 'cancelled')
    ORDER BY b.id DESC
  `);

exports.getAllBookings = async (_req, res) => {
  try {
    const result = await exports.fetchAllBookingsRows();
    res.json(result);
  } catch (error) {
    res.status(500).json(error);
  }
};

// HAG-31 BUG-B: rich per-room lines (type + amount) that the booking-detail
// endpoint used to omit. Mirrors the room-row query + nights/rowTotal math the
// full-booking handler uses, so both views report the same numbers. Returns an
// array of {roomNumber, roomId, roomType, tariff, gstPercent, quantity, nights, rowTotal}.
const fetchBookingRoomsDetail = async (id, checkIn, checkOut) => {
  const nights =
    checkIn && checkOut
      ? Math.max(
          Math.round((new Date(checkOut) - new Date(checkIn)) / (1000 * 60 * 60 * 24)),
          1,
        )
      : 1;

  const rows = await query(
    `
      SELECT
        COALESCE(r.room_number, br.guest_name, CONCAT('Room #', br.id)) AS roomNumber,
        IFNULL(r.id, br.room_id) AS roomId,
        rc.name AS roomType,
        br.rate_per_night AS tariff,
        COALESCE(NULLIF(br.gst_percent, 0), 5) AS gstPercent,
        1 AS quantity
      FROM booking_rooms br
      LEFT JOIN rooms r            ON r.id = br.room_id
      LEFT JOIN room_categories rc ON rc.id = br.category_id
      WHERE br.booking_id = ?
      ORDER BY r.room_number ASC, br.id ASC
    `,
    [id],
  );

  return (rows || []).map((row) => {
    const tariff = Number(row.tariff || 0);
    const qty = Number(row.quantity || 1);
    const gst = Number(row.gstPercent || 0);
    const perNightBase = tariff * qty;
    const perNightGst = (perNightBase * gst) / 100;
    const rowTotal = perNightBase * nights + perNightGst * nights;
    return {
      roomNumber: row.roomNumber,
      roomId: row.roomId,
      roomType: row.roomType || null,
      tariff,
      gstPercent: gst,
      quantity: qty,
      nights,
      rowTotal,
    };
  });
};

exports.getBookingById = async (req, res) => {
  try {
    const result = await query(
      `
        SELECT
          b.id AS bookingId,
          b.booking_code AS bookingCode,
          b.booking_code,
          ${resolveGuestName} AS guest_name,
          pg.mobile,
          pg.guest_email,
          DATE_FORMAT(b.check_in, '%Y-%m-%d') AS check_in,
          DATE_FORMAT(b.check_out, '%Y-%m-%d') AS check_out,
          b.status AS booking_status,
          b.adults,
          b.children,
          b.infants,
          b.total_rooms,
          b.total_guests,
          b.subtotal,
          b.tax_amount,
          b.total_amount,
          b.advance_amount,
          ${stay.due("b")} AS balance_amount,
          b.currency,
          b.special_requests,
          b.cancellation_reason AS cancel_reason,
          b.created_at,
          rms.rooms
        FROM bookings b
        ${primaryGuestJoin}
        ${roomGuestJoin}
        ${roomsJoin}
        WHERE b.id = ?
        LIMIT 1
      `,
      [req.params.id],
    );

    const booking = result[0] || null;
    if (!booking) {
      return res.json(null);
    }

    // Additive: the existing `rooms` GROUP_CONCAT string is kept as-is; the
    // rich per-room detail is exposed on a new `roomsDetail` field.
    booking.roomsDetail = await fetchBookingRoomsDetail(booking.bookingId, booking.check_in, booking.check_out);
    res.json(booking);
  } catch (error) {
    res.status(500).json(error);
  }
};

exports.getBookingWizard = async (req, res) => {
  try {
    const payload = await getBookingWizardDataById(req.params.id);
    res.json(payload);
  } catch (error) {
    if (process.env.NODE_ENV !== "test") {
      console.error("Booking wizard fetch failed:", error);
    }
    res.status(500).json({ message: "Booking wizard fetch failed", error: "Internal server error" });
  }
};

exports.updateBooking = async (req, res) => {
  const { guest_name, mobile } = req.body;
  const id = req.params.id;

  try {
    // Guest name lives on booking_rooms in v4 — keep the room lines in sync.
    if (guest_name !== undefined) {
      await query("UPDATE booking_rooms SET guest_name = ? WHERE booking_id = ?", [
        guest_name || null,
        id,
      ]);
    }

    // Phone lives on guest_profiles; refresh the primary linked guest profile.
    if (mobile !== undefined) {
      await query(
        `
          UPDATE guest_profiles gp
          JOIN booking_guests bg ON bg.guest_profile_id = gp.id
          SET gp.phone = ?
          WHERE bg.booking_id = ?
            AND bg.is_primary = 1
        `,
        [String(mobile || "").trim() || null, id],
      );
    }

    res.json({ message: "Updated Successfully" });
  } catch (error) {
    res.status(500).json(error);
  }
};

exports.getFullBooking = async (req, res) => {
  const id = req.params.id;

  try {
    const summaryResult = await query(
      `
        SELECT
          b.id AS bookingId,
          b.booking_code AS bookingCode,
          b.booking_code,
          ${resolveGuestName} AS guest_name,
          pg.mobile,
          pg.guest_email,
          DATE_FORMAT(b.check_in, '%Y-%m-%d') AS check_in,
          DATE_FORMAT(b.check_out, '%Y-%m-%d') AS check_out,
          '12:00' AS arrival,
          '10:00' AS departure,
          b.status AS booking_status,
          bs.type AS bookingType,
          bs.name AS bookingSource,
          NULL AS bookingReference,
          pg.address,
          pg.owner_name,
          sr.description AS guest_notes,
          NULL AS internal_notes,
          -- HAG-45 B6: company name + GST used to hardcode NULL here, so the
          -- edit screen re-opened both fields blank even though updateFullBooking
          -- persists them onto the guest profile. Read them back through the
          -- same join as address/owner.
          pg.company_name,
          pg.company_gst,
          IFNULL(pay.paidAmount, 0) AS paidAmount,
          -- HAG-45 B8: the discount is now persisted on the bookings row and
          -- read back instead of the literal 0 (so "submitted but not applied"
          -- disappears from the round-trip).
          COALESCE(b.discount_amount, 0) AS discountAmount,
          IFNULL(pay.refundAmount, 0) AS refundAmount,
          -- HAG-34 E2: a booking with NO payment method yet reads back as null
          -- (was the literal string 'Pending', which matches no <option> in the
          -- edit form and rendered a blank select). Existing Cash/UPI/...
          -- values are unchanged; the FE edit pre-fill treats null as '' (the
          -- "Select Mode" option) instead of fabricating "Cash".
          NULLIF(pm.name, '') AS paymentMode,
          NULL AS paymentRemarks,
          COALESCE(bt.totalAmount, 0) AS totalAmount,
          (
            COALESCE(bt.totalAmount, 0) -
            (IFNULL(pay.paidAmount, 0) - IFNULL(pay.refundAmount, 0))
          ) AS remainingAmount,
          ${stay.folioNet("b.id")} AS folioNet,
          brp.adults,
          brp.children,
          gid.id_proof_type,
          gid.id_proof_number
        FROM bookings b
        LEFT JOIN booking_sources bs ON bs.id = b.source_id
        LEFT JOIN special_requests sr ON sr.booking_id = b.id
        ${primaryGuestJoin}
        ${roomGuestJoin}
        ${guestIdJoin}
        ${paymentsJoin}
        ${bookingRoomsTotalJoin}
        LEFT JOIN (
          SELECT booking_id,
                 IFNULL(SUM(adults), 0) AS adults,
                 IFNULL(SUM(children), 0) AS children
          FROM booking_rooms
          GROUP BY booking_id
        ) brp ON brp.booking_id = b.id
        WHERE b.id = ?
        LIMIT 1
      `,
      [id],
    );

    const roomsResult = await query(
      `
        SELECT
          COALESCE(r.room_number, br.guest_name, CONCAT('Room #', br.id)) AS room_number,
          IFNULL(r.id, br.room_id) AS roomId,
          rc.name AS roomType,
          br.rate_per_night AS tariff,
          -- Rows written before the gst_percent column landed are 0; the
          -- resort bills room rent at 5% GST, so read those back as 5.
          COALESCE(NULLIF(br.gst_percent, 0), 5) AS gst,
          br.total,
          1 AS quantity,
          br.adults,
          br.children,
          'EP' AS meal_plan,
          br.guest_name,
          br.notes
        FROM booking_rooms br
        LEFT JOIN rooms r            ON r.id = br.room_id
        LEFT JOIN room_categories rc ON rc.id = br.category_id
        WHERE br.booking_id = ?
        ORDER BY r.room_number ASC, br.id ASC
      `,
      [id],
    );

    // Aggregate guestCapacity (sum of adults + children across all room lines)
    const summary = summaryResult[0] || {};
    const paxSum = {
      adults: Number(summary.adults || 0),
      children: Number(summary.children || 0),
    };
    // HAG-45 B4: the form's Guest Capacity field is a NUMBER ("Adults +
    // Children") — the create path sends the numeric total and /pax splits it.
    // The old reader emitted a display string ("5 (3 Adults + 2 Children)") as
    // `guestCapacity`, so the numeric prefill read blank on every edit. Emit
    // the number the form wants and keep the string as a separate display field.
    const guestCapacity = paxSum.adults + paxSum.children;
    const guestCapacityDisplay = `${guestCapacity} (${paxSum.adults} Adults + ${paxSum.children} Children)`;

    const nights =
      summary.check_in && summary.check_out
        ? Math.max(
            Math.round(
              (new Date(summary.check_out) - new Date(summary.check_in)) / (1000 * 60 * 60 * 24),
            ),
            1,
          )
        : 1;

    // Recompute total per-row AND overall total using per-night tariff * nights * qty + GST
    const enrichedRooms = (roomsResult || []).map((row) => {
      const tariff = Number(row.tariff || 0);
      const qty = Number(row.quantity || 1);
      const gst = Number(row.gst || 0);
      const perNightBase = tariff * qty;
      const perNightGst = (perNightBase * gst) / 100;
      const rowTotal = perNightBase * nights + perNightGst * nights;
      return {
        ...row,
        nights,
        rowTotal,
      };
    });

    const storedTotal = Number(summary.totalAmount || 0);
    const recalculatedTotal = enrichedRooms.reduce(
      (sum, r) => sum + Number(r.rowTotal || 0),
      0,
    );

    // If we have enriched rows, prefer the recalculated multi-night total.
    const emittedTotal = recalculatedTotal > 0 ? recalculatedTotal : storedTotal;

    // HAG-34 E3: the edit form's Paid/Partial/Pending dropdown had no value to
    // pre-fill from — the endpoint never carried a paymentStatus. Compute it
    // from the SAME completed paid basis the summary already reports
    // (paidAmount/refundAmount, non-refund completed payments) against the
    // real total, so the screen matches the folio. total=0 -> 'Pending'.
    const netPaid = Number(summary.paidAmount || 0) - Number(summary.refundAmount || 0);

    // HAG-45 B1: the SQL `remainingAmount` above is computed from the STORED
    // booking_rooms.total rollup (bt.totalAmount) — which is 0/stale when the
    // room lines are missing or zero, so an unpaid ₹2,100 invoice printed a
    // ₹0 balance. Recalculate the remaining from the recalculated GST-
    // inclusive room total (the `totalAmount` this response emits), net of the
    // persisted discount — and keep that discounted payable total consistent
    // with the paymentStatus threshold below.
    const discountNum = Number(summary.discountAmount || 0);
    const payableTotal = Math.max(emittedTotal - discountNum + Number(summary.folioNet || 0), 0);
    const remainingAmount = Math.max(payableTotal - netPaid, 0);

    let paymentStatus = "Pending";
    if (payableTotal > 0) {
      if (netPaid >= payableTotal - 0.005) paymentStatus = "Paid";
      else if (netPaid > 0) paymentStatus = "Partial";
    }

    res.json({
      ...summary,
      guestCapacity,
      // HAG-45 B4: the human-facing "5 (3 Adults + 2 Children)" — kept for the
      // display-only consumers; the form prefill uses the numeric guestCapacity.
      guestCapacityDisplay,
      nights,
      rooms: enrichedRooms,
      totalAmount: emittedTotal,
      // HAG-45 B1/B8: authoritative remaining + the discount the booking now
      // actually carries (was hardcoded 0 in the SELECT, so it read back 0).
      remainingAmount,
      discountAmount: discountNum,
      // HAG-34 E3: additive — the form's status dropdown now pre-fills from this.
      paymentStatus,
      // HAG-34 E4: the booking's owner (primary guest profile's owner_name;
      // '' when never set) — the form pre-fills from this.
      owner: summary.owner_name ? String(summary.owner_name) : "",
    });
  } catch (error) {
    res.status(500).json(error);
  }
};

exports.updateFullBooking = async (req, res) => {
  const id = req.params.id;
  const {
    guest_name,
    guest_email,
    mobile,
    company_name,
    rooms,
    paidAmount,
    discountAmount,
    paymentMode,
    paymentRemarks,
    checkIn,
    checkOut,
    arrival,
    departure,
    bookingType,
    bookingSource,
    bookingReference,
    address,
    owner,
    guestNotes,
    internalNotes,
    idProofType,
    idProofNumber,
  } = req.body;

  const roomList = Array.isArray(rooms)
    ? rooms
    : String(rooms || "")
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);

  let connection;
  try {
    const query = async (sql, params = []) => (await (connection || db).query(sql, params))[0];
    if (Array.isArray(rooms)) {
      const seen = new Set();
      if (!rooms.length) return res.status(400).json({message: "Select at least one room"});
      for (const room of rooms) {
        const number = String(room?.room_number || room?.roomNumber || "").trim();
        const [match] = await query(number
          ? "SELECT id, category_id, room_number FROM rooms WHERE room_number = ?"
          : "SELECT id, category_id, room_number FROM rooms WHERE id = ?",
          [number || Number(room?.roomId || room?.id || 0)]);
        if (!match?.category_id || seen.has(match.id)) {
          return res.status(400).json({message: "Select valid, distinct rooms"});
        }
        seen.add(match.id);
        Object.assign(room, {roomId: match.id, categoryId: match.category_id, room_number: match.room_number});
      }
    }
    // OVERLAP CHECK for edit mode: validate rooms against new date range
    const roomNumbers = roomList
      .map((room) => String(room.room_number || room.roomNumber || "").trim())
      .filter(Boolean);

    let effectiveCheckIn = checkIn;
    let effectiveCheckOut = checkOut;
    if (!effectiveCheckIn || !effectiveCheckOut) {
      const currentGuestRows = await query(
        "SELECT check_in, check_out FROM bookings WHERE id = ? LIMIT 1",
        [id],
      );
      if (currentGuestRows.length) {
        effectiveCheckIn = effectiveCheckIn || currentGuestRows[0].check_in;
        effectiveCheckOut = effectiveCheckOut || currentGuestRows[0].check_out;
      }
    }

    if (roomNumbers.length && effectiveCheckIn && effectiveCheckOut) {
      // toDateOnly normalises both incoming strings and Date objects from MySQL.
      const overlapCheckIn = toDateOnly(effectiveCheckIn);
      const overlapCheckOut = toDateOnly(effectiveCheckOut);

      if (overlapCheckIn && overlapCheckOut) {
        const roomInventoryModel = require("../models/hotelRoomInventoryModel");
        const overlap = await roomInventoryModel.validateRoomAvailability({
          roomNumbers,
          checkIn: overlapCheckIn,
          checkOut: overlapCheckOut,
          excludeBookingId: Number(id),
        });

        if (!overlap.available && overlap.conflicts.length) {
          const conflict = overlap.conflicts[0];
          return res.status(409).json({
            message: `Room ${conflict.roomNumber} is already occupied from ${toDateOnly(conflict.check_in)} to ${toDateOnly(conflict.check_out)}. This room is not available for the selected dates.`,
            conflict: conflict,
          });
        }
      }
    }

    connection = await db.getConnection();
    await connection.beginTransaction();
    const locked = await query("SELECT id FROM bookings WHERE id = ? FOR UPDATE", [id]);
    if (!locked.length) {
      await connection.rollback();
      return res.status(404).json({message: "Booking not found"});
    }
    // Guest name is denormalised onto booking_rooms in v4; dates live on bookings.
    if (guest_name !== undefined) {
      await query("UPDATE booking_rooms SET guest_name = ? WHERE booking_id = ?", [
        guest_name || null,
        id,
      ]);
    }

    await query(
      `
        UPDATE bookings
        SET check_in = COALESCE(?, check_in),
            check_out = COALESCE(?, check_out),
            cancellation_reason = COALESCE(?, cancellation_reason)
        WHERE id = ?
      `,
      [checkIn ?? null, checkOut ?? null, null, id],
    );

    // Guest email / phone live on the primary linked guest profile.
    // HAG-45 B5 write half: the old COALESCE(?, old) could never clear a
    // stored value — a blanked email/address field stayed on the profile even
    // after the edit. Now a PRESENT-but-blank value clears it; a present
    // value writes; an ABSENT field (undefined) leaves the stored value
    // untouched. The FE edit form always sends both fields, so "clearing"
    // means the user blanked the field on purpose.
    if (guest_email !== undefined || mobile !== undefined) {
      const nextEmail =
        guest_email === undefined ? null : guest_email === null || guest_email === "" ? "" : String(guest_email).trim() || null;
      const nextPhone =
        mobile === undefined
          ? null
          : mobile === null || mobile === ""
            ? ""
            : String(mobile).trim() || null;
      if (nextEmail !== null || nextPhone !== null) {
        await query(
          `
            UPDATE guest_profiles gp
            JOIN booking_guests bg ON bg.guest_profile_id = gp.id
            SET gp.email = COALESCE(?, gp.email),
                gp.phone = COALESCE(?, gp.phone)
            WHERE bg.booking_id = ?
              AND bg.is_primary = 1
          `,
          [nextEmail, nextPhone, id],
        );
      }
    }

    // Source type / name map onto booking_sources; keep the booking's source_id
    // pointing at an existing (or newly created) source row when provided.
    if (bookingSource || bookingType) {
      const sourceName = String(bookingSource || bookingType || "").trim();
      if (sourceName) {
        const existingSource = await query(
          "SELECT id FROM booking_sources WHERE name = ? LIMIT 1",
          [sourceName],
        );
        let sourceId = existingSource[0]?.id;
        if (!sourceId) {
          const [inserted] = await connection.query(
            "INSERT INTO booking_sources (name, type, is_active) VALUES (?, 'other', 1)",
            [sourceName],
          );
          sourceId = inserted.insertId;
        }
        if (sourceId) {
          await query("UPDATE bookings SET source_id = ? WHERE id = ?", [sourceId, id]);
        }
      }
    }

    // HAG-45 B5: same clear-semantics as email above — a blanked address
    // clears the stored value; the old `address || null` under COALESCE could
    // never clear.
    if (address !== undefined) {
      const nextAddress =
        address === null || String(address).trim() === "" ? "" : String(address).trim() || null;
      await query(
        `
          UPDATE guest_profiles gp
          JOIN booking_guests bg ON bg.guest_profile_id = gp.id
          SET gp.address_line1 = COALESCE(?, gp.address_line1)
          WHERE bg.booking_id = ?
            AND bg.is_primary = 1
        `,
        [nextAddress, id],
      );
    }

    // HAG-34 E4: the edit path dropped the Owner field entirely (the new-
    // booking path sends it on /pax but updateFullBooking never read it), so a
    // value typed in the edit form was silently lost. Persist it the same way
    // updatePax does — COALESCE-guarded, only when a real string is present, so
    // an absent/empty owner never wipes a stored one.
    if (owner !== undefined) {
      const ownerName = String(owner ?? "").trim();
      if (ownerName) {
        await query(
          `
            UPDATE guest_profiles gp
            JOIN booking_guests bg ON bg.guest_profile_id = gp.id
            SET gp.owner_name = COALESCE(?, gp.owner_name)
            WHERE bg.booking_id = ?
              AND bg.is_primary = 1
          `,
          [ownerName, id],
        );
      }
    }

    // HAG-45 B6: Company name + GST round-trip. The new-booking path parks the
    // company on booking_sources (and drops the GST entirely); on edit there was
    // nowhere to persist them, so reopening the booking always showed blank
    // company/GST. Persist both on the primary guest profile (COALESCE-guarded,
    // only when present, mirroring owner above) and have getFullBooking read
    // them back.
    if (company_name !== undefined) {
      const companyName = String(company_name ?? "").trim() || null;
      const companyGst = String(req.body.company_gst ?? req.body.gstNumber ?? "").trim() || null;
      await query(
        `
          UPDATE guest_profiles gp
          JOIN booking_guests bg ON bg.guest_profile_id = gp.id
          SET gp.company_name = COALESCE(?, gp.company_name),
              gp.company_gst  = COALESCE(?, gp.company_gst)
          WHERE bg.booking_id = ?
            AND bg.is_primary = 1
        `,
        [companyName, companyGst, id],
      );
    }

    // HAG-45 B8: the discount was destructured but only used to gate the
    // payment branch — it was never written anywhere, so the "discount
    // submitted but not applied" round-trip lost the value. Persist it on the
    // bookings row; getFullBooking + remainingAmount read it back and net it
    // against the total. (0 / absent = unchanged.)
    if (discountAmount !== undefined) {
      const discountNum = Math.max(Number(discountAmount) || 0, 0);
      await query("UPDATE bookings SET discount_amount = ? WHERE id = ?", [discountNum, id]);
    }

    // Payments are recorded in the v4 `payments` table.
    const paymentFieldsProvided =
      paidAmount !== undefined || discountAmount !== undefined || paymentMode !== undefined;

    if (paymentFieldsProvided && Number(paidAmount ?? 0) > 0) {
      const methodRows = await query(
        "SELECT id FROM payment_methods WHERE LOWER(name) = LOWER(?) LIMIT 1",
        [paymentMode || "Cash"],
      );
      let methodId = methodRows[0]?.id;
      if (!methodId) {
        const fallback = await query("SELECT id FROM payment_methods ORDER BY id ASC LIMIT 1");
        methodId = fallback[0]?.id || null;
      }
      if (methodId) {
        const paidAmountNum = Number(paidAmount ?? 0);
        const idempotencyKey = req.body?.idempotencyKey ?? req.body?.idempotency_key ?? null;

        if (idempotencyKey) {
          // M-F10 (HAG-30) explicit-key path (unchanged): a client-supplied
          // idempotency key dedupes re-submits of the same logical payment.
          const keyed = await query(
            `SELECT id FROM payments WHERE booking_id = ? AND payment_type = 'payment' AND reference_no = ? AND status = 'completed' ORDER BY id DESC LIMIT 1`,
            [id, `idem:${idempotencyKey}`],
          );
          if (!keyed[0]?.[0]) {
            await query(
              `INSERT INTO payments
                 (booking_id, amount, payment_method_id, payment_type, reference_no, status, received_by)
               VALUES (?, ?, ?, 'payment', ?, 'completed', ?)`,
              [id, paidAmountNum, methodId, `idem:${idempotencyKey}`, req.user?.id || null],
            );
          }
        } else {
          // HAG-31 BUG-C: the FE re-PUTs the CUMULATIVE paidAmount on every edit,
          // so the old "insert the full amount on each save" re-recorded the whole
          // sum every time. Record only the positive delta: what this booking has
          // NOT already had recorded. `alreadyRecorded` uses the same completed basis
          // the summary reports paidAmount on (non-refund completed payments), so a
          // later save that leaves paidAmount unchanged records nothing, and a save
          // that truly increases the paid amount records only the increase.
          const alreadyRows = await query(
            `SELECT COALESCE(SUM(CASE WHEN p.payment_type = 'refund' THEN 0 ELSE p.amount END), 0) AS already
               FROM ${completedPayments} p WHERE p.booking_id = ? AND p.status = 'completed'`,
            [id],
          );
          const alreadyRecorded = Number(alreadyRows[0]?.already || 0);
          const delta = Math.round((paidAmountNum - alreadyRecorded) * 100) / 100;

          if (delta > 0.005) {
            const remark =
              (paymentRemarks ? `${paymentRemarks} — ` : "") +
              `payment on save, delta ${delta} of ${paidAmountNum}`;
            await query(
              `INSERT INTO payments
                 (booking_id, amount, payment_method_id, payment_type, reference_no, status, received_by)
               VALUES (?, ?, ?, 'payment', ?, 'completed', ?)`,
              [id, delta, methodId, remark, req.user?.id || null],
            );
          }
          // delta <= 0 (paid amount unchanged or decreased on re-save): record
          // nothing — no new row, no phantom income.
        }
      }
    }

    // Special requests absorb the legacy reference-notes free text.
    if (guestNotes || internalNotes) {
      const existingNote = await query(
        "SELECT id FROM special_requests WHERE booking_id = ? ORDER BY id DESC LIMIT 1",
        [id],
      );
      const noteText = [guestNotes, internalNotes].filter(Boolean).join("\n") || null;
      if (existingNote.length) {
        await query("UPDATE special_requests SET description = ? WHERE id = ?", [
          noteText,
          existingNote[0].id,
        ]);
      } else {
        await query(
          "INSERT INTO special_requests (booking_id, request_type, description, status) VALUES (?, 'other', ?, 'pending')",
          [id, noteText],
        );
      }
    }

    if (Array.isArray(rooms)) {
      const keepRoomIds = [];
      for (const room of roomList) {
        const roomNo = String(room.room_number || room.roomNumber || "").trim();
        const roomId = Number(room.roomId || room.id || 0);
        if (!roomNo && !roomId) continue;

        const resolvedRoomId = roomId;
        const resolvedCategoryId = room.categoryId;
        const target = await query(
          `
            SELECT id, adults, children FROM booking_rooms
            WHERE booking_id = ?
              AND (${resolvedRoomId ? "room_id = ?" : "CAST(guest_name AS CHAR) = ?"})
            ORDER BY id ASC
            LIMIT 1
          `,
          resolvedRoomId ? [id, resolvedRoomId] : [id, roomNo],
        );

        const tariff = Number(room.tariff ?? room.rate_per_night ?? 0);
        const gst = Number(room.gst ?? 0);
        const total = Number(room.total ?? 0);
        const existingRow = target[0] || null;
        // HAG-45 B2: an edit re-PUTs the whole room list but the FE payload
        // carries NO per-room pax, so the old `adults ?? 1` reset every room
        // line to 1A+0C on save (and B7's aggregate followed it down). Honour
        // an explicit pax value when one is sent; otherwise PRESERVE the stored
        // line's counts (new line: 0, not 1).
        const adults =
          room.adults != null
            ? Number(room.adults)
            : existingRow
              ? Number(existingRow.adults ?? 0)
              : 0;
        const children =
          room.children != null
            ? Number(room.children)
            : existingRow
              ? Number(existingRow.children ?? 0)
              : 0;

        if (existingRow) {
          keepRoomIds.push(Number(existingRow.id));
          await query(
            `
              UPDATE booking_rooms
              SET rate_per_night = ?,
                  room_charge = ?,
                  total = ?,
                  gst_percent = ?,
                  adults = ?,
                  children = ?,
                  notes = COALESCE(?, notes)
              WHERE id = ?
            `,
            [tariff, tariff, total, gst, adults, children, room.mealPlan || null, existingRow.id],
          );
        } else if (resolvedRoomId && resolvedCategoryId) {
          // Reject a room when its booking line cannot be confirmed. Otherwise
          // pruning stale lines below could silently turn an invalid edit into
          // a partial room replacement.
          // HAG-45 B3: a room ADDED to an existing booking had no booking_rooms
          // line, and the old loop `continue`'d past it — so the added room
          // never persisted and its pax/total silently vanished. Insert the
          // line (recomputeBookingTotals below folds its total in).
          const nights = room.nights != null ? Number(room.nights) : 1;
          const lineTotal = total || tariff * nights;
          const inserted = await query(
            `
              INSERT INTO booking_rooms
                (booking_id, room_id, category_id, rate_per_night, nights, room_charge, total, guest_name, adults, children, gst_percent, notes)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `,
            [
              id,
              resolvedRoomId,
              resolvedCategoryId,
              tariff,
              nights,
              tariff,
              lineTotal,
              room.guest_name || room.guestName || guest_name || null,
              adults,
              children,
              gst,
              room.mealPlan || null,
            ],
          );
          const insertedId = inserted.insertId;
          if (insertedId) keepRoomIds.push(insertedId);
          else throw new Error(`Failed to save room ${roomNo || resolvedRoomId} on booking ${id}`);
        } else {
          throw new Error(`Unknown room ${roomNo || roomId} cannot be saved on booking ${id}`);
        }
      }
      if (req.body.replaceRooms === true && keepRoomIds.length === rooms.length) {
        await query(
          "DELETE FROM booking_rooms WHERE booking_id = ? AND id NOT IN (" + keepRoomIds.map(() => "?").join(",") + ")",
          [id, ...keepRoomIds],
        );
      }
    }
    await recomputeBookingTotals(id, query);

    // ID proof: upsert into guest_identifications.  Unlike guest_profiles
    // (which always has exactly one primary row per booking), there may be
    // zero, one, or several ID rows — so we REPLACE the oldest row rather
    // than INSERT blindly, which would create duplicates on every save.
    if (idProofType !== undefined || idProofNumber !== undefined) {
      const rawLabel = String(idProofType ?? "").trim();
      const idNumber = String(idProofNumber ?? "").trim();
      const idType = rawLabel ? mapIdProofLabelToEnum(rawLabel) : null;
      // `query` returns the rows array; `await db.query` would return
      // [rows, fields], which is how this used to silently mis-read.
      const existingIdRows = await query(
        "SELECT id FROM guest_identifications WHERE booking_id = ? ORDER BY id ASC LIMIT 1",
        [id],
      );
      const existingId = existingIdRows[0] || null;

      if (existingId) {
        await query(
          `UPDATE guest_identifications SET id_type = ?, id_number = ? WHERE id = ?`,
          [idType, idNumber || null, existingId.id],
        );
      } else if (rawLabel || idNumber) {
        const primaryGuestRows = await query(
          "SELECT guest_profile_id FROM booking_guests WHERE booking_id = ? AND is_primary = 1 LIMIT 1",
          [id],
        );
        await query(
          `INSERT INTO guest_identifications (booking_id, guest_profile_id, id_type, id_number)
           VALUES (?, ?, ?, ?)`,
          [id, primaryGuestRows[0]?.guest_profile_id || null, idType, idNumber || null],
        );
      }
    }

    await connection.commit();
    connection.release();
    connection = null;
    const updatedBooking = await getBookingSummaryById(id);
    const syncedRoomNumbers = roomList.length
      ? roomList
          .map((room) => String(room.room_number || room.roomNumber || "").trim())
          .filter(Boolean)
      : String(updatedBooking?.rooms || "")
          .split(",")
          .map((item) => item.trim())
          .filter(Boolean);

    const shouldSyncRoomState =
      Boolean(checkIn || checkOut) && updatedBooking && isCheckedIn(updatedBooking.booking_status);

    if (shouldSyncRoomState && syncedRoomNumbers.length) {
      await Promise.all(
        syncedRoomNumbers.map((roomNumber) =>
          roomInventoryModel.updateRoomOperationalState({
            roomNumber,
            guestName: updatedBooking.guest_name || null,
            status: "Occupied",
            checkIn: updatedBooking.check_in || null,
            checkOut: updatedBooking.check_out || null,
          }),
        ),
      );
    }

    res.json({ message: "Full Booking Updated" });
  } catch (error) {
    if (connection) await connection.rollback();
    if (process.env.NODE_ENV !== "test") {
      console.error(error);
    }
    res.status(500).json({ message: "Full booking update failed", error: "Internal server error" });
  } finally {
    connection?.release();
  }
};

exports.deleteBooking = async (req, res) => {
  const id = req.params.id;

  try {
    const result = await query(
      "DELETE FROM bookings WHERE id=? AND NOT EXISTS (SELECT 1 FROM payments WHERE booking_id=?)",
      [id,id]);
    if (!result.affectedRows) return res.status(409).json({message:"Booking is unavailable or has payment history. Keep the cancelled record for reconciliation."});

    res.json({ message: "Booking Deleted" });
  } catch (error) {
    if (error.errno===1451) return res.status(409).json({message:"Booking has linked records"});
    res.status(500).json({message:"Unable to delete booking"});
  }
};

exports.refundBooking = atomicWrite(async (req, res, {query,conn,booking:locked,afterCommit}) => {
  const id = req.params.id;
  const amount = Number(req.body.amount || 0);

  try {
    if (!Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({ message: "Refund amount must be a positive number" });
    }

    const key = req.body.idempotencyKey || req.body.idempotency_key;
    if (key) {
      const [prior] = await query("SELECT id,amount FROM payments WHERE booking_id=? AND payment_type='refund' AND reference_no=? AND status='completed'",[id,"idem:"+key]);
      if (prior) return Number(prior.amount)===amount ? res.json({existing:true,paymentId:prior.id}) : res.status(409).json({message:"Refund reference already used"});
    }
    const [paid] = await query(`SELECT SUM(IF(payment_type='refund',-amount,amount)) net FROM ${completedPayments} p WHERE booking_id=?`,[id]);
    const advance = Number(locked.advance_amount || 0);
    if (amount > Number(paid.net ?? advance) || Math.abs(amount*100-Math.round(amount*100))>1e-6)
      return res.status(400).json({message:"Refund exceeds net payments or has invalid precision"});

    const methodRows = await query("SELECT id FROM payment_methods ORDER BY id ASC LIMIT 1");
    const methodId = methodRows[0]?.id || null;
    if (!methodId) {
      return res.status(500).json({ message: "No payment method configured" });
    }

    await query(
      `INSERT INTO payments
         (booking_id, amount, payment_method_id, payment_type, status, reference_no)
       VALUES (?, ?, ?, 'refund', 'completed', ?)`,
      [id, amount, methodId, key ? "idem:"+key : null],
    );

    // Mirror updateAdvance's rollup in reverse so the booking's own totals move.
    // (HAG-45 B8: net the persisted discount so a discounted booking's balance
    // stays consistent; discount_amount is 0 on every non-discounted row, so
    // this is byte-identical to the old expression there.)
    const refund = Math.min(amount, advance);
    await query(
      `UPDATE bookings
       SET advance_amount = GREATEST(advance_amount - ?, 0),
           balance_amount = ${stay.balance}
       WHERE id = ?`,
      [refund, id],
    );

    res.json({ message: "Refund Done" });
  } catch (error) {
    res.status(500).json(error);
  }
}, {lockBooking:true});

exports.updateAdvance = atomicWrite(async (req, res, {query,conn,booking:locked,afterCommit}) => {
  const data = { ...req.body, booking_id: req.params.id };
  const amount = Number(data.amount || data.paidAmount || 0);

  try {
    const discount = Number(data.discount ?? data.discountAmount ?? 0);
    if (![amount,discount].every(n=>Number.isFinite(n) && n>=0 && Math.abs(n*100-Math.round(n*100))<=1e-6) || amount+discount<=0)
      return res.status(400).json({message:"Invalid advance"});
    if (["cancelled","checked_out"].includes(locked.status)) return res.status(409).json({message:"Booking closed"});
    // v4: record the advance as a payment row.
    const methodRows = await query(
      "SELECT id FROM payment_methods WHERE LOWER(name) = LOWER(?) LIMIT 1",
      [data.paymentMode || data.payment_mode || "Cash"],
    );
    let methodId = methodRows[0]?.id;
    if (!methodId) {
      const fallback = await query("SELECT payment_methods.id FROM payment_methods ORDER BY id ASC LIMIT 1");
      methodId = fallback[0]?.id || null;
    }

    // M-F07/M-F10 (HAG-30): write-side idempotency. Two layers:
    //  (1) a client-supplied idempotencyKey — a re-submit with the same key
    //      finds the original row and no-ops (returns the existing row).
    //  (2) no key: a same-booking/same-amount/same-remarks re-submit inside a
    //      5-minute window is treated as a network retry and no-ops. Two
    //      deliberate, spaced-out identical payments still post.
    const idempotencyKey = data.idempotencyKey ?? data.idempotency_key ?? null;
    const reference = data.remarks || data.paymentRemarks || null;

    // Keep the booking's own advance/balance rollups in sync — but only when
    // a real payment row was inserted. A duplicate (idempotency match) no-ops
    // both the insert AND the rollup so a retry can't double the booking totals.
    if (!methodId) throw Error("No payment method configured");
    let advanceInserted = false;
    if (methodId && amount > 0) {
      if (idempotencyKey) {
        const existing = await query(
          `SELECT id, amount FROM payments
             WHERE booking_id = ? AND payment_type = 'advance' AND reference_no = ?
               AND status = 'completed'
             ORDER BY id DESC LIMIT 1`,
          [data.booking_id, `idem:${idempotencyKey}`],
        );
        if (existing?.[0]) {
          if (Number(existing[0].amount)!==amount) return res.status(409).json({message:"Advance reference already used"});
          return res.json({
            message: "Duplicate advance ignored (idempotency match)",
            existing: true,
            paymentId: existing[0].id,
          });
        }
      }

      const recent = idempotencyKey ? [] : await query(
        `SELECT id FROM payments
           WHERE booking_id = ? AND payment_type = 'advance' AND status = 'completed'
             AND amount = ?
             AND (? IS NULL AND reference_no IS NULL OR reference_no = ?)
             AND created_at > (NOW() - INTERVAL 5 MINUTE)
           ORDER BY id DESC LIMIT 1`,
        [data.booking_id, amount, reference, reference],
      );
      if (recent?.[0]) {
        return res.json({
          message: "Duplicate advance ignored (identical payment within 5 minutes)",
          existing: true,
          paymentId: recent[0].id,
        });
      }

    }
    if (discount > 0 || data.expectedBalance != null) {
      const [current] = await query(`SELECT ${stay.balance} AS due FROM bookings WHERE id=?`,[data.booking_id]);
      const due = Math.round(Number(current.due)*100);
      if ((data.expectedBalance != null && due !== Math.round(Number(data.expectedBalance)*100))
          || Math.round((discount+amount-(data.discountMode==="additional" ? 0 : Number(locked.discount_amount||0)))*100)>due)
        return res.status(409).json({message:"Balance changed or exceeded. Refresh the booking."});
      if (discount > 0) {
        const next = data.discountMode==="additional" ? Number(locked.discount_amount || 0)+discount : discount;
        await query("UPDATE bookings SET discount_amount=? WHERE id=?",[next,data.booking_id]);
        if (amount === 0) {
          await stay.refresh(conn,data.booking_id);
          return res.json({message:"Discount applied"});
        }
      }
    }
    if (amount>0) {
      await query(
        `INSERT INTO payments
           (booking_id, amount, payment_method_id, payment_type, reference_no, status, received_by)
         VALUES (?, ?, ?, 'advance', ?, 'completed', ?)`,
        [
          data.booking_id,
          amount,
          methodId,
          idempotencyKey ? `idem:${idempotencyKey}` : reference,
          req.user?.id || null,
        ],
      );
      advanceInserted = true;
    }

    if (advanceInserted) {
      // HAG-45 B8: net the persisted discount in the balance rollup (0 on
      // every non-discounted row — behavior there unchanged).
      await query(
        `UPDATE bookings
       SET advance_amount = advance_amount + ?,
           balance_amount = ${stay.balance}
       WHERE id = ?`,
        [amount, data.booking_id],
      );
    }

    // Respond immediately — invoice PDF generation runs in background
    res.json({ message: "Payment Added + History Saved" });

    // Generate invoice PDF in background (no WhatsApp auto-send to avoid duplicates)
    afterCommit(async () => {
      try {
        const InvoiceModel = require("../models/InvoiceModel");
        const invoice = await InvoiceModel.generateCustomerInvoice(Number(req.params.id));
        if (!invoice) return;
        await InvoicePdfService.generateInvoicePdf(invoice);
      } catch (pdfErr) {
        console.error("[auto-pdf] invoice generation failed:", pdfErr.message);
      }
    });

    // Auto-print advance payment receipt — but using the SAME full
    // "Tax_Invoice" design as the invoice PDF (not the thin ADV receipt).
    // The invoice payload (items, GST, dates, totals) is fetched live so
    // the printed sheet is 100% identical to the Tax_Invoice_*.pdf file;
    // if it can't be built, fall back to the thin advance data.
    afterCommit(async () => {
      try {
        const { InvoicePrintService } = require("../services/InvoicePrintService");
        const InvoiceModel = require("../models/InvoiceModel");
        const booking = await getBookingSummaryById(req.params.id);

        let invoiceData;
        try {
          invoiceData = await InvoiceModel.generateCustomerInvoice(Number(req.params.id));
        } catch {
          invoiceData = null;
        }

        invoiceData = invoiceData
          ? {
              ...invoiceData,
              invoiceNo: invoiceData.invoiceNo || `ADV-${req.params.id}`,
              paymentMode: invoiceData.paymentMode || data.paymentMode || "Cash",
              printedBy: "System (Advance)",
            }
          : {
              bookingId: req.params.id,
              invoiceNo: `ADV-${req.params.id}`,
              customerName: booking?.guest_name || "Guest",
              phone: booking?.mobile || "",
              roomNumber: booking?.rooms || "",
              totalAmount: Number(data.amount || data.paidAmount || 0),
              discount: Number(data.discountAmount || data.discount_amount || 0),
              subtotal: Number(data.amount || data.paidAmount || 0),
              tax: 0,
              paymentMode: data.paymentMode || "Cash",
              paymentStatus: "Paid",
              printedBy: "System (Advance)",
            };

        await InvoicePrintService.immediatePrintInvoice("advance_payment", invoiceData);
      } catch (err) {
        console.error("[auto-print] advance receipt failed:", err.message);
      }
    });
  } catch (paymentError) {
    if (process.env.NODE_ENV !== "test") {
      console.error(paymentError);
    }
    res.status(500).json({
      message: "Payment history failed",
      error: paymentError.message,
    });
  }
}, {lockBooking:true});

exports.checkInBooking = atomicWrite(async (req, res, {query,conn,booking:locked,afterCommit}) => {
  try {
    const booking = await getBookingSummaryById(req.params.id,query);
    if (!booking) {
      return res.status(404).json({ message: "Booking not found" });
    }

    if (["cancelled","checked_out"].includes(locked.status)) return res.status(409).json({message:"Booking closed"});
    await query("UPDATE bookings SET status = 'checked_in' WHERE id = ?", [req.params.id]);
    await query("UPDATE rooms r JOIN booking_rooms br ON br.room_id=r.id SET r.status='occupied' WHERE br.booking_id=?", [req.params.id]);

    res.json({ message: "Booking checked in successfully" });
  } catch (error) {
    if (process.env.NODE_ENV !== "test") {
      console.error(error);
    }
    res.status(500).json({ message: "Check-in failed" });
  }
}, {lockBooking:true});

exports.checkOutBooking = async (req, res) => {
  const id = req.params.id;
  let conn;
  try {
    conn = await db.getConnection();
    await conn.beginTransaction();
    const [[booking]] = await conn.query("SELECT status FROM bookings WHERE id=? FOR UPDATE", [id]);
    if (!booking || booking.status !== "checked_in") {
      await conn.rollback();
      return res.status(booking ? 409 : 404).json({message: booking ? "Guest must be checked in" : "Booking not found"});
    }
    await stay.refresh(conn,id);
    const [[row]] = await conn.query("SELECT balance_amount FROM bookings WHERE id=?", [id]);
    const remainingAmount = Number(row.balance_amount);
    if (!Number.isFinite(remainingAmount) || row.balance_amount == null) throw Error("Missing balance");
    if (remainingAmount > 0) {
      await conn.commit();
      return res.status(409).json({message: "Collect the outstanding balance before checkout", remainingAmount});
    }
    await conn.query("UPDATE bookings SET status='checked_out' WHERE id=?", [id]);
    await conn.query("UPDATE rooms r JOIN booking_rooms br ON br.room_id=r.id SET r.status='cleaning' WHERE br.booking_id=?", [id]);
    await conn.commit();
    res.json({message:"Booking checked out successfully"});
  } catch (error) {
    if (conn) await conn.rollback();
    res.status(500).json({message:"Check-out failed"});
  } finally {
    conn?.release();
  }
};

exports.cancelBooking = atomicWrite(async (req, res, {query,conn,booking:locked,afterCommit}) => {
  try {
    const booking = await getBookingSummaryById(req.params.id,query);
    const cancelReason = String(req.body?.reason || "").trim();

    if (!booking) {
      return res.status(404).json({ message: "Booking not found" });
    }

    if (!cancelReason) {
      return res.status(400).json({ message: "Cancellation reason is required" });
    }

    if (locked.status==="checked_out" || isCheckedIn(booking.booking_status)) {
      return res.status(400).json({ message: "Checked-in booking cannot be cancelled from this flow" });
    }

    // Re-cancelling an already-cancelled booking must not refund again — the
    // advance is only ever returned once. Without this guard a double-click or
    // a retried request silently doubles the refund amount.
    if (String(booking.booking_status || "").toLowerCase() === "cancelled") {
      return res.status(200).json({
        message: "Booking is already cancelled",
        alreadyCancelled: true,
        refunded: false,
      });
    }

    await query(
      "UPDATE bookings SET status = 'cancelled', cancellation_reason = ? WHERE id = ?",
      [cancelReason, req.params.id],
    );

    // Refund only what has actually been received and not yet returned, so a
    // partial refund followed by a cancellation tops up rather than duplicates.
    const [bookingAdvance] = await query(
        `SELECT
           SUM(CASE WHEN payment_type = 'refund' THEN 0 ELSE amount END) AS received,
           SUM(CASE WHEN payment_type = 'refund' THEN amount ELSE 0 END) AS alreadyRefunded
         FROM ${completedPayments} p WHERE booking_id = ? AND status = 'completed'`,
        [req.params.id],
      );

    const advanceAmount = Math.max(
      0,
      Number(bookingAdvance?.received ?? locked.advance_amount ?? 0) - Number(bookingAdvance?.alreadyRefunded || 0),
    );
    if (advanceAmount > 0) {
      const methodRows = await query("SELECT id FROM payment_methods ORDER BY id ASC LIMIT 1");
      const methodId = methodRows[0]?.id || null;
      if (!methodId) throw Error("No payment method configured");
      if (methodId) {
        await query(
          `INSERT INTO payments
             (booking_id, amount, payment_method_id, payment_type, status)
           VALUES (?, ?, ?, 'refund', 'completed')`,
          [req.params.id, advanceAmount, methodId],
        );
      }
    }

    await query("UPDATE bookings SET advance_amount=0,balance_amount=0 WHERE id=?", [req.params.id]);
    const roomNumbers = String(booking?.rooms || "")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);

    // Best-effort housekeeping sync. The `housekeeping` table is created
    // lazily by the /api/housekeeping route, not at boot (schema-v4.sql ships
    // only the housekeeping_* child tables), so it is absent on a fresh
    // install where housekeeping has never been touched. Without this guard
    // the UPDATE below throws ER_NO_SUCH_TABLE *after* the status has already
    // flipped to 'cancelled' and the room is already released — turning a
    // successful cancel into a 500. Check the table once; when it is absent
    // there is nothing to sync, so the per-room update is a true no-op.
    let housekeepingReady = true;
    try {
      await query("SELECT roomNo FROM housekeeping LIMIT 0");
    } catch (e) {
      // Only an absent table is tolerated; any other error still syncs per
      // room below exactly as before (it will surface there, as it used to).
      housekeepingReady = e && e.code !== "ER_NO_SUCH_TABLE";
    }

    await Promise.all(
      roomNumbers.map(async (roomNumber) => {
        await query("UPDATE rooms SET status='available' WHERE room_number=? AND status='reserved'", [roomNumber]);

        if (housekeepingReady) {
          await query(
            "UPDATE housekeeping SET status = ? WHERE CAST(roomNo AS CHAR) = CAST(? AS CHAR)",
            ["Vacant Clean", roomNumber],
          );
        }
      }),
    );

    // Send cancellation notification to customer + admin
    if (WhatsAppService) {
      afterCommit(async () => {
        try {
          const customerNumber = booking.mobile || booking.guest_phone || "";
          let adminNumber = "";
          try {
            const adminRows = await new Promise((resolve, reject) => {
              db.query(
                "SELECT id, name, email, phone FROM register WHERE LOWER(role) = 'admin' AND phone IS NOT NULL AND TRIM(phone) <> '' ORDER BY id ASC LIMIT 1",
                (err, rows) => (err ? reject(err) : resolve(rows)),
              );
            });
            adminNumber = adminRows?.[0]?.phone || "";
          } catch { /* ignore */ }

          const result = await WhatsAppService.sendBookingCancellation(
            {
              bookingId: booking.bookingId,
              bookingCode: booking.booking_code,
              guestName: booking.guest_name,
              phone: booking.mobile || booking.phone,
              cancelReason,
              refundAmount: advanceAmount,
              advanceAmount,
            },
            {
              customerNumber,
              adminNumber,
            },
          );
          console.log(`[cancel] booking ${req.params.id} cancellation sent`, result);
        } catch (cancelErr) {
          console.error("[cancel] notification failed for booking", req.params.id, cancelErr.message || cancelErr);
        }
      });
    }

    res.json({ message: "Booking cancelled successfully" });
  } catch (error) {
    if (process.env.NODE_ENV !== "test") {
      console.error(error);
    }
    res.status(500).json({ message: "Booking cancellation failed" });
  }
}, {lockBooking:true});

exports.getBookingHistory = async (_req, res) => {
  try {
    const result = await query(`
      SELECT
        b.id AS bookingId,
        b.booking_code AS bookingCode,
        ${resolveGuestName} AS guest_name,
        pg.mobile,
        pg.guest_email,
        DATE_FORMAT(b.check_in, '%Y-%m-%d') AS check_in,
        DATE_FORMAT(b.check_out, '%Y-%m-%d') AS check_out,
        b.status AS booking_status,
        NULL AS company_name,
        COALESCE(bt.totalAmount, 0) AS totalAmount,
        IFNULL(pay.paidAmount, 0) AS paidAmount,
        0 AS discountAmount,
        IFNULL(pay.refundAmount, 0) AS refundAmount,
        COALESCE(NULLIF(pm.name, ''), 'Pending') AS paymentMode,
        (IFNULL(pay.paidAmount, 0) - IFNULL(pay.refundAmount, 0)) AS netPaid,
        (
          COALESCE(bt.totalAmount, 0) -
          (IFNULL(pay.paidAmount, 0) - IFNULL(pay.refundAmount, 0))
        ) AS remainingAmount,
        rms.rooms,
        rdt.roomDetails
      FROM bookings b
      ${primaryGuestJoin}
      ${roomGuestJoin}
      ${roomsJoin}
      ${roomDetailsJoin}
      ${paymentsJoin}
      ${bookingRoomsTotalJoin}
      WHERE LOWER(IFNULL(b.status, '')) = 'checked_out'
      ORDER BY b.id DESC
    `);

    res.json(result);
  } catch (error) {
    res.status(500).json(error);
  }
};

exports.getPaymentHistory = async (req, res) => {
  const bookingId = req.params.id;

  try {
    const result = await query(
      `
        SELECT
          p.id,
          p.amount,
          0 AS discount_amount,
          COALESCE(NULLIF(pm.name, ''), 'Cash') AS payment_mode,
          p.created_at,
          ${resolveGuestName} AS guest_name,
          rms.rooms
        FROM payments p
        LEFT JOIN bookings b ON b.id = p.booking_id
        ${primaryGuestJoin}
        ${roomGuestJoin}
        ${roomsJoin}
        LEFT JOIN payment_methods pm ON pm.id = p.payment_method_id
        WHERE p.booking_id = ?
        ORDER BY p.id DESC
      `,
      [bookingId],
    );

    res.json(result);
  } catch (error) {
    res.status(500).json(error);
  }
};
