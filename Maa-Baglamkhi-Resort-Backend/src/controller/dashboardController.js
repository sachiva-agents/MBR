const db = require("../config/db");

const tableExists = async (tableName) => {
  // information_schema, not SHOW: mysql2's query() returns SHOW output as two
  // result sets, so `rows` here is an array of result sets and rows.length is
  // the number of sets — 2 whether the table exists or not. Every tableExists
  // call went permanently true for every table.
  const [rows] = await db.query(
    "SELECT 1 FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ? LIMIT 1",
    [tableName],
  );
  return Array.isArray(rows) && rows.length > 0;
};

const columnExists = async (tableName, columnName) => {
  // information_schema, not SHOW COLUMNS: SHOW returns two result sets too, so
  // the tuple destructure handed us an array of sets and the length check was
  // true even when the column was missing.
  const [rows] = await db.query(
    "SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ? LIMIT 1",
    [tableName, columnName],
  );
  return Array.isArray(rows) && rows.length > 0;
};

const getCount = async (sql, params = []) => {
  const [rows] = await db.query(sql, params);
  return Number(rows?.[0]?.count || 0);
};

const getTotal = async (sql, params = []) => {
  const [rows] = await db.query(sql, params);
  return Number(rows?.[0]?.total || 0);
};

const detectDateColumn = async (table, candidates) => {
  const [rows] = await db.query(
    "SELECT column_name FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ?",
    [table],
  );
  const present = new Set((Array.isArray(rows) ? rows : []).map((row) => row.column_name));
  for (const col of candidates) {
    if (present.has(col)) return col;
  }
  return null;
};

const formatDateKey = (value) => {
  if (!value) return "";
  if (typeof value === "string") {
    return value.slice(0, 10);
  }

  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";

  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const todayKey = () => formatDateKey(new Date());

const resolveBillSource = async (rangeConditionBuilder) => {
  const candidates = ["restaurant_bills", "bills"];
  let fallback = null;

  for (const tableName of candidates) {
    if (!(await tableExists(tableName))) continue;

    const totalColumn = (await columnExists(tableName, "total")) ? "total" : "subtotal";
    const createdColumn = (await columnExists(tableName, "created_at")) ? "created_at" : "date";
    const source = { tableName, totalColumn, createdColumn };
    if (!fallback) fallback = source;

    const [countRows] = await db.query(`
      SELECT COUNT(*) AS count
      FROM ${tableName}
      WHERE ${rangeConditionBuilder(createdColumn)}
    `);
    const countData = countRows[0];
    if (Number(countData?.count || 0) > 0) {
      return source;
    }
  }

  return fallback;
};

const resolveRoomSource = async () => {
  if (await tableExists("rooms")) return "rooms";
  return "";
};

const classifyRoomStatus = (value) => {
  const status = String(value || "").toLowerCase();
  if (status.includes("occupied") || status.includes("checked in") || status.includes("in house")) {
    return "Occupied";
  }
  if (status.includes("cleaning") || status.includes("dirty")) {
    return "Cleaning";
  }
  if (status.includes("blocked") || status.includes("maintenance") || status.includes("out of service")) {
    return "Maintenance";
  }
  return "Available";
};

const getTotalRooms = async () => {
  const sourceTable = await resolveRoomSource();
  if (!sourceTable) return 0;
  return getCount(`SELECT COUNT(*) AS count FROM ${sourceTable}`);
};

const getOccupiedRooms = async () => {
  const sourceTable = await resolveRoomSource();
  if (!sourceTable) return 0;

  const [rows] = await db.query(
    `SELECT COALESCE(status, 'Available') AS status, room_number FROM ${sourceTable}`
  );
  const inHouse = await getInHouseRoomNumbers();
  return rows.reduce(
    (count, row) =>
      count +
      (isRoomOccupied(row.status, row.room_number, inHouse) ? 1 : 0),
    0,
  );
};

// HAG-35 BUG-O: "occupied" used to mean "guest physically checked in" —
// rooms.status only flips on check-in/check-out, so a freshly CONFIRMED
// booking (the common case) counted as 0 occupied and the overview looked
// disconnected from the bookings a user was actually making. In-house
// basis instead: a room covered by a booking with status
// (confirmed / checked_in / reserved) whose stay spans TODAY
// (check_in <= today < check_out; the guest leaves on check_out day, so
// it is exclusive). Response shapes are unchanged — this only feeds the
// Occupied count.
const getInHouseRoomNumbers = async () => {
  if (!(await tableExists("bookings")) || !(await tableExists("booking_rooms"))) {
    return new Set();
  }
  let rows = [];
  try {
    [rows] = await db.query(
      `SELECT DISTINCT r.room_number
         FROM bookings b
         JOIN booking_rooms br ON br.booking_id = b.id
         JOIN rooms r ON r.id = br.room_id
         WHERE b.status IN ('confirmed', 'checked_in', 'reserved')
           AND b.check_in <= CURDATE()
           AND b.check_out > CURDATE()`
    );
  } catch (err) {
    rows = [];
  }
  const set = new Set();
  (Array.isArray(rows) ? rows : []).forEach((row) => {
    if (row && row.room_number) set.add(String(row.room_number).trim().toLowerCase());
  });
  return set;
};

// A room is occupied when it is in-house booked OR its stored status already
// says so. Out-of-service wins: a room whose status is Cleaning/Maintenance
// (a block the housekeeping team put on it) stays in its own bucket even if a
// stale in-house booking still references it — the card asks that the
// Cleaning/Maintenance buckets keep reading off rooms.status as before. Each
// room is de-duplicated (counted once) even when both signals would fire.
const isRoomOccupied = (status, roomNumber, inHouse) => {
  const base = classifyRoomStatus(status);
  if (base === "Cleaning" || base === "Maintenance") return false;
  if (inHouse.has(String(roomNumber || "").trim().toLowerCase())) return true;
  return base === "Occupied";
};


const getTodayRevenue = async () => {
  let total = 0;

  // 1. Invoices generated today — authoritative billing (room + food + GST − discount)
  if (await tableExists("invoices")) {
    const dateColumn = await detectDateColumn("invoices", [
      "created_at", "createdAt", "date", "invoice_date", "invoiceDate",
      "generated_at", "generatedAt", "issued_at", "issuedAt", "bill_date", "billDate",
    ]);
    if (dateColumn) {
      const hasTotalAmount = await columnExists("invoices", "total_amount");
      const hasFinalTotal = await columnExists("invoices", "final_total");
      const amountCol = hasTotalAmount ? "total_amount" : hasFinalTotal ? "final_total" : null;

      if (amountCol) {
        total += await getTotal(`
          SELECT COALESCE(SUM(${amountCol}), 0) AS total
          FROM invoices
          WHERE DATE(${dateColumn}) = CURDATE()
            AND ${amountCol} > 0
        `);
      }
    }
  }

  // 2. Restaurant / shop sales today
  const salesSource = await resolveBillSource((createdColumn) =>
    `DATE(${createdColumn}) = CURDATE()`,
  );
  if (salesSource) {
    total += await getTotal(`
      SELECT COALESCE(SUM(${salesSource.totalColumn}), 0) AS total
      FROM ${salesSource.tableName}
      WHERE DATE(${salesSource.createdColumn}) = CURDATE()
        AND ${salesSource.totalColumn} IS NOT NULL
        AND ${salesSource.totalColumn} > 0
    `);
  }

  // 3. Banquet bookings happening today
  if (await tableExists("banquet_bookings") && await tableExists("banquet_halls")) {
    const hasStartTime = await columnExists("banquet_bookings", "start_time");
    const hasEventDate = await columnExists("banquet_bookings", "event_date");
    const hasCreatedAt = await columnExists("banquet_bookings", "created_at");

    if (hasStartTime) {
      total += await getTotal(`
        SELECT COALESCE(SUM(
          COALESCE(h.rate_per_hour, 0)
          * GREATEST(1, CEIL(TIMESTAMPDIFF(MINUTE, b.start_time, b.end_time) / 60))
          + COALESCE(b.decoration_fee, 0)
        ),
          0
        ) AS total
        FROM banquet_bookings b
        LEFT JOIN banquet_halls h ON h.id = b.hall_id
        WHERE DATE(b.start_time) = CURDATE()
          AND LOWER(IFNULL(b.status, 'confirmed')) <> 'cancelled'
      `);
    } else if (hasEventDate) {
      const hasRatePerHour = await columnExists("banquet_halls", "rate_per_hour");
      const hasRatePerHourCamel = await columnExists("banquet_halls", "ratePerHour");
      const rateCol = hasRatePerHour ? "rate_per_hour" : hasRatePerHourCamel ? "ratePerHour" : null;

      if (rateCol) {
        total += await getTotal(`
          SELECT COALESCE(SUM(
            COALESCE(h.${rateCol}, 0)
            * GREATEST(1, COALESCE(b.duration_hours, 1))
            + COALESCE(b.decoration_fee, 0)
          ),
            0
          ) AS total
          FROM banquet_bookings b
          LEFT JOIN banquet_halls h ON h.id = b.hall_id
          WHERE DATE(b.event_date) = CURDATE()
            AND LOWER(IFNULL(b.status, 'confirmed')) <> 'cancelled'
        `);
      } else {
        total += await getTotal(`
          SELECT COALESCE(SUM(COALESCE(b.decoration_fee, 0)), 0) AS total
          FROM banquet_bookings b
          WHERE DATE(b.event_date) = CURDATE()
            AND LOWER(IFNULL(b.status, 'confirmed')) <> 'cancelled'
        `);
      }
    } else if (hasCreatedAt) {
      const hasRatePerHour = await columnExists("banquet_halls", "rate_per_hour");
      const hasRatePerHourCamel = await columnExists("banquet_halls", "ratePerHour");
      const rateCol = hasRatePerHour ? "rate_per_hour" : hasRatePerHourCamel ? "ratePerHour" : null;

      if (rateCol) {
        total += await getTotal(`
          SELECT COALESCE(SUM(
            COALESCE(h.${rateCol}, 0)
            * GREATEST(1, COALESCE(b.duration_hours, 1))
            + COALESCE(b.decoration_fee, 0)
          ),
            0
          ) AS total
          FROM banquet_bookings b
          LEFT JOIN banquet_halls h ON h.id = b.hall_id
          WHERE DATE(b.created_at) = CURDATE()
            AND LOWER(IFNULL(b.status, 'confirmed')) <> 'cancelled'
        `);
      } else {
        total += await getTotal(`
          SELECT COALESCE(SUM(COALESCE(b.decoration_fee, 0)), 0) AS total
          FROM banquet_bookings b
          WHERE DATE(b.created_at) = CURDATE()
            AND LOWER(IFNULL(b.status, 'confirmed')) <> 'cancelled'
        `);
      }
    }
  }

  // 4. Hotel bookings with check-in today (room revenue for today). The
  // booking row carries check_in; guest_profiles is an identity table with no
  // booking dates, so a direct join is not an option.
  if (await tableExists("bookings") && await tableExists("room_tariff")) {
    if (await columnExists("bookings", "check_in")) {
      total += await getTotal(`
        SELECT COALESCE(SUM(rt.total), 0) AS total
        FROM bookings g
        INNER JOIN room_tariff rt ON rt.booking_id = g.id
        WHERE DATE(g.check_in) = CURDATE()
          AND LOWER(IFNULL(g.status, 'confirmed')) <> 'cancelled'
          AND rt.total IS NOT NULL AND rt.total > 0
      `);
    } else if (await columnExists("bookings", "check_in_date")) {
      total += await getTotal(`
        SELECT COALESCE(SUM(rt.total), 0) AS total
        FROM bookings g
        INNER JOIN room_tariff rt ON rt.booking_id = g.id
        WHERE DATE(g.check_in_date) = CURDATE()
          AND LOWER(IFNULL(g.status, 'confirmed')) <> 'cancelled'
          AND rt.total IS NOT NULL AND rt.total > 0
      `);
    }
  }

  // 5. Accounts income entries posted today, including manual income records.
  if (await tableExists("accounts_transactions")) {
    total += await getTotal(`
      SELECT COALESCE(SUM(amount), 0) AS total
      FROM accounts_transactions
      WHERE DATE(date) = CURDATE()
        AND type = 'Income'
        AND is_deleted = 0
        AND amount > 0
    `);
  }

  // 6. Payment history incomes today that are not already covered by paid invoices.
  if (await tableExists("payment_history")) {
    const hasInvoiceTable = await tableExists("invoices");
    const hasInvoiceBookingId = hasInvoiceTable && (await columnExists("invoices", "booking_id"));
    const hasPaymentStatus = hasInvoiceTable && (await columnExists("invoices", "payment_status"));
    const hasStatus = hasInvoiceTable && (await columnExists("invoices", "status"));

    if (hasInvoiceTable && hasInvoiceBookingId) {
      const paidStatusExpr = hasPaymentStatus && hasStatus
        ? "LOWER(COALESCE(i.payment_status, i.status, 'pending'))"
        : hasPaymentStatus
          ? "LOWER(COALESCE(i.payment_status, 'pending'))"
          : hasStatus
            ? "LOWER(COALESCE(i.status, 'pending'))"
            : "'pending'";

      total += await getTotal(`
        SELECT COALESCE(SUM(COALESCE(ph.amount, 0)), 0) AS total
        FROM payment_history ph
        LEFT JOIN invoices i
          ON i.booking_id = ph.booking_id
          AND ${paidStatusExpr} = 'paid'
        WHERE DATE(ph.created_at) = CURDATE()
          AND COALESCE(ph.amount, 0) > 0
          AND i.id IS NULL
      `);
    } else {
      total += await getTotal(`
        SELECT COALESCE(SUM(COALESCE(ph.amount, 0)), 0) AS total
        FROM payment_history ph
        WHERE DATE(ph.created_at) = CURDATE()
          AND COALESCE(ph.amount, 0) > 0
      `);
    }
  }

  return total;
};

const getGuestStayRows = async () => {
  if (await tableExists("bookings")) {
    const hasBookingCode = await columnExists("bookings", "booking_code");
    const hasCheckIn = await columnExists("bookings", "check_in");
    const hasCheckInDate = await columnExists("bookings", "check_in_date");
    const hasCheckOut = await columnExists("bookings", "check_out");
    const hasStatus = await columnExists("bookings", "status");
    const hasGuestName = await columnExists("bookings", "guest_name");

    if (hasCheckIn || hasCheckInDate) {
      const codeExpr = hasBookingCode ? "b.booking_code" : "b.id";
      const checkInExpr = hasCheckIn ? "b.check_in" : "b.check_in_date";
      const checkOutExpr = hasCheckOut ? "b.check_out" : "b.check_in_date";
      const guestNameExpr = hasGuestName ? "b.guest_name" : "CONCAT('Booking ', b.id)";

      const [rows] = await db.query(`
        SELECT
          b.id,
          ${codeExpr} AS booking_code,
          ${guestNameExpr} AS guest_name,
          ${checkInExpr} AS check_in,
          ${checkOutExpr} AS check_out,
          b.status AS booking_status
        FROM bookings b
        ORDER BY b.id DESC
      `);

      return rows.map((row) => ({
        id: row.id,
        bookingId: row.id,
        bookingCode: row.booking_code || "",
        guestName: row.guest_name || "Guest",
        mobile: "",
        checkIn: formatDateKey(row.check_in),
        checkOut: formatDateKey(row.check_out),
        bookingStatus: row.booking_status || "Confirmed",
      }));
    }
  }

  if (await tableExists("guest_profiles") && await tableExists("room_tariff")) {
    const hasCheckIn = await columnExists("guest_profiles", "check_in");
    const hasCheckInDate = await columnExists("guest_profiles", "check_in_date");

    if (hasCheckIn) {
      const [rows] = await db.query(`
        SELECT
          id,
          id AS booking_code,
          CONCAT(first_name, ' ', COALESCE(last_name, '')) AS guest_name,
          check_in,
          check_out,
          booking_status,
          phone AS mobile
        FROM guest_profiles
        ORDER BY id DESC
      `);

      return rows.map((row) => ({
        id: row.id,
        bookingId: row.id,
        bookingCode: row.booking_code || "",
        guestName: row.guest_name || "Guest",
        mobile: row.mobile || "",
        checkIn: formatDateKey(row.check_in),
        checkOut: formatDateKey(row.check_out),
        bookingStatus: row.booking_status || "Confirmed",
      }));
    }
  }

  return [];
};

const isInactiveBooking = (booking) => {
  const status = String(booking.bookingStatus || "").toLowerCase();
  return status.includes("cancel") || status.includes("checked out");
};

const isCheckedInBooking = (booking) => {
  const status = String(booking.bookingStatus || "").toLowerCase();
  return status.includes("checked in") || status.includes("occupied") || status.includes("in house");
};

const getArrivalMetrics = async () => {
  const targetDate = todayKey();
  const bookings = await getGuestStayRows();

  const expectedArrivalDetails = bookings.filter(
    (booking) => booking.checkIn === targetDate && !isInactiveBooking(booking),
  );
  const expectedCheckoutDetails = bookings.filter(
    (booking) => booking.checkOut === targetDate && !isInactiveBooking(booking),
  );
  const todayCheckinDetails = bookings.filter(
    (booking) => booking.checkIn === targetDate && isCheckedInBooking(booking),
  );

  return {
    expectedArrivals: expectedArrivalDetails.length,
    expectedCheckouts: expectedCheckoutDetails.length,
    todayCheckins: todayCheckinDetails.length,
    expectedArrivalDetails,
    expectedCheckoutDetails,
    todayCheckinDetails,
  };
};

const getTotalRevenueGenerated = async () => {
  let total = 0;

  // 1. Invoices — authoritative billing totals (room + food + GST − discount)
  if (await tableExists("invoices")) {
    const hasTotalAmount = await columnExists("invoices", "total_amount");
    const hasFinalTotal = await columnExists("invoices", "final_total");
    if (hasTotalAmount) {
      total += await getTotal(`
        SELECT COALESCE(SUM(total_amount), 0) AS total
        FROM invoices
        WHERE total_amount > 0
      `);
    } else if (hasFinalTotal) {
      total += await getTotal(`
        SELECT COALESCE(SUM(final_total), 0) AS total
        FROM invoices
        WHERE final_total > 0
      `);
    }
  }

  // 2. Hotel bookings via guest_profiles + room_tariff (only bookings NOT already
  //    covered by an invoice to avoid double-counting)
  if (await tableExists("guest_profiles") && await tableExists("room_tariff")) {
    const hasInvoices = await tableExists("invoices");
    let excludeClause = "";
    let params = [];

    if (hasInvoices) {
      const [invoiceBookingRows] = await db.query(
      "SELECT DISTINCT booking_id FROM invoices WHERE booking_id IS NOT NULL AND booking_id > 0",
    );
      const invoiceIds = invoiceBookingRows
        .map((r) => Number(r.booking_id))
        .filter(Boolean);
      if (invoiceIds.length > 0) {
        const placeholders = invoiceIds.map(() => "?").join(",");
        excludeClause = `AND gp.id NOT IN (${placeholders})`;
        params = invoiceIds;
      }
    }

    total += await getTotal(
      `
      SELECT COALESCE(SUM(rt.total), 0) AS total
      FROM guest_profiles gp
      INNER JOIN room_tariff rt ON rt.booking_id = gp.id
      WHERE rt.total IS NOT NULL AND rt.total > 0
      ${excludeClause}
    `,
      params,
    );
  }

  // 3. Restaurant bills
  const salesSource = await resolveBillSource(() => "1 = 1");
  if (salesSource) {
    total += await getTotal(`
      SELECT COALESCE(SUM(${salesSource.totalColumn}), 0) AS total
      FROM ${salesSource.tableName}
      WHERE ${salesSource.totalColumn} IS NOT NULL AND ${salesSource.totalColumn} > 0
    `);
  }

  // 4. Banquet bookings — rate × hours + decoration fee
  if (await tableExists("banquet_bookings") && await tableExists("banquet_halls")) {
    const hasRatePerHour = await columnExists("banquet_halls", "rate_per_hour");
    const hasRatePerHourCamel = await columnExists("banquet_halls", "ratePerHour");
    if (hasRatePerHour || hasRatePerHourCamel) {
      const rateCol = hasRatePerHour ? "rate_per_hour" : "ratePerHour";
      total += await getTotal(`
        SELECT COALESCE(SUM(
          COALESCE(h.${rateCol}, 0)
          * GREATEST(1, CEIL(TIMESTAMPDIFF(MINUTE, b.start_time, b.end_time) / 60))
          + COALESCE(b.decoration_fee, 0)
        ),
          0
        ) AS total
        FROM banquet_bookings b
        LEFT JOIN banquet_halls h ON h.id = b.hall_id
        WHERE LOWER(IFNULL(b.status, 'confirmed')) <> 'cancelled'
      `);
    } else {
      total += await getTotal(`
        SELECT COALESCE(SUM(COALESCE(b.decoration_fee, 0)), 0) AS total
        FROM banquet_bookings b
        WHERE LOWER(IFNULL(b.status, 'confirmed')) <> 'cancelled'
      `);
    }
  }

  return total;
};

exports.getMetrics = async (_req, res) => {
  try {
    const [
      totalRooms,
      occupiedRooms,
      todayRevenue,
      totalRevenueGenerated,
      arrivalMetrics,
    ] =
      await Promise.all([
        getTotalRooms(),
        getOccupiedRooms(),
        getTodayRevenue(),
        getTotalRevenueGenerated(),
        getArrivalMetrics(),
      ]);

    res.json({
      totalRooms,
      occupiedRooms,
      todayRevenue,
      todayCheckins: arrivalMetrics.todayCheckins,
      expectedArrivals: arrivalMetrics.expectedArrivals,
      expectedCheckouts: arrivalMetrics.expectedCheckouts,
      totalRevenueGenerated,
      expectedArrivalDetails: arrivalMetrics.expectedArrivalDetails,
      expectedCheckoutDetails: arrivalMetrics.expectedCheckoutDetails,
      todayCheckinDetails: arrivalMetrics.todayCheckinDetails,
    });
  } catch (error) {
    console.error("Error fetching dashboard metrics:", error);
    res.status(500).json({ message: "Error fetching metrics" });
  }
};

const getMonthlyRevenueChart = async () => {
  const months = Array.from({ length: 6 }, (_, index) => {
    const date = new Date();
    date.setMonth(date.getMonth() - (5 - index), 1);
    return {
      key: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`,
      name: date.toLocaleDateString("en-IN", { month: "short" }),
      Online: 0,
      Offline: 0,
    };
  });

  const monthMap = new Map(months.map((item) => [item.key, item]));

  // v4: guest_profiles is an identity table with no check_in column. Booking
  // dates and status live on bookings.
  if (await tableExists("bookings")) {
    const [hotelRows] = await db.query(`
      SELECT
        DATE_FORMAT(b.check_in, '%Y-%m') AS monthKey,
        COALESCE(SUM(rt.total), 0) AS total
      FROM bookings b
      LEFT JOIN room_tariff rt ON rt.booking_id = b.id
      WHERE b.check_in >= DATE_SUB(DATE_FORMAT(CURDATE(), '%Y-%m-01'), INTERVAL 5 MONTH)
        AND LOWER(COALESCE(b.status, 'confirmed')) NOT IN ('cancelled')
      GROUP BY DATE_FORMAT(b.check_in, '%Y-%m')
    `);

    hotelRows.forEach((row) => {
      const target = monthMap.get(String(row.monthKey || ""));
      if (target) target.Online = Number(row.total || 0);
    });
  }

  const salesSource = await resolveBillSource(
    (createdColumn) =>
      `${createdColumn} >= DATE_SUB(DATE_FORMAT(CURDATE(), '%Y-%m-01'), INTERVAL 5 MONTH)`,
  );
  if (salesSource) {
    const [restaurantRows] = await db.query(`
      SELECT
        DATE_FORMAT(${salesSource.createdColumn}, '%Y-%m') AS monthKey,
        COALESCE(SUM(${salesSource.totalColumn}), 0) AS total
      FROM ${salesSource.tableName}
      WHERE ${salesSource.createdColumn} >= DATE_SUB(DATE_FORMAT(CURDATE(), '%Y-%m-01'), INTERVAL 5 MONTH)
      GROUP BY DATE_FORMAT(${salesSource.createdColumn}, '%Y-%m')
    `);

    restaurantRows.forEach((row) => {
      const target = monthMap.get(String(row.monthKey || ""));
      if (target) target.Offline = Number(row.total || 0);
    });
  }

  return months;
};

const getRoomOccupancyChart = async () => {
  const base = [
    { name: "Occupied", value: 0 },
    { name: "Available", value: 0 },
    { name: "Cleaning", value: 0 },
    { name: "Maintenance", value: 0 },
  ];
  const bucketMap = new Map(base.map((item) => [item.name, item]));

  const sourceTable = await resolveRoomSource();
  if (!sourceTable) return base;

  // HAG-35 BUG-O: same in-house basis as getOccupiedRooms — a room with a
  // confirmed/reserved/checked-in booking spanning today buckets as
  // Occupied even though rooms.status still says "available" (it only
  // flips on check-in/check-out). The Cleaning/Maintenance buckets keep
  // bucketing off rooms.status exactly as before; the de-dupe is that a
  // room covered by BOTH an in-house booking and a status is counted once,
  // in Occupied (the guest physically has the room). The 4-bucket array
  // shape is unchanged.
  const [rows] = await db.query(
    `SELECT COALESCE(status, 'Available') AS status, room_number FROM ${sourceTable}`
  );
  const inHouse = await getInHouseRoomNumbers();
  rows.forEach((row) => {
    if (isRoomOccupied(row.status, row.room_number, inHouse)) {
      bucketMap.get("Occupied").value += 1;
      return;
    }
    const bucket = classifyRoomStatus(row.status);
    bucketMap.get(bucket).value += 1;
  });

  return Array.from(bucketMap.values());
};

const getFoodSalesChart = async () => {
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date();
    date.setDate(date.getDate() - (6 - index));
    return {
      key: date.toISOString().slice(0, 10),
      name: date.toLocaleDateString("en-IN", { weekday: "short" }),
      value: 0,
    };
  });
  const dayMap = new Map(days.map((item) => [item.key, item]));

  const salesSource = await resolveBillSource(
    (createdColumn) => `DATE(${createdColumn}) >= DATE_SUB(CURDATE(), INTERVAL 6 DAY)`,
  );
  if (!salesSource) return days;

  const [rows] = await db.query(`
    SELECT
      DATE(${salesSource.createdColumn}) AS dayKey,
      COALESCE(SUM(${salesSource.totalColumn}), 0) AS total
    FROM ${salesSource.tableName}
    WHERE DATE(${salesSource.createdColumn}) >= DATE_SUB(CURDATE(), INTERVAL 6 DAY)
    GROUP BY DATE(${salesSource.createdColumn})
    ORDER BY DATE(${salesSource.createdColumn})
  `);

  rows.forEach((row) => {
    const key = row.dayKey instanceof Date
      ? row.dayKey.toISOString().slice(0, 10)
      : String(row.dayKey || "").slice(0, 10);
    const target = dayMap.get(key);
    if (target) target.value = Number(row.total || 0);
  });

  return days;
};

exports.getCharts = async (_req, res) => {
  try {
    const [monthlyRevenue, roomOccupancy, foodSales] = await Promise.all([
      getMonthlyRevenueChart(),
      getRoomOccupancyChart(),
      getFoodSalesChart(),
    ]);

    res.json({
      monthlyRevenue,
      roomOccupancy,
      foodSales,
    });
  } catch (error) {
    console.error("Error fetching dashboard charts:", error);
    res.status(500).json({ message: "Error fetching dashboard charts" });
  }
};
