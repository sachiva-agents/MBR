/**
 * HAG-48 — consolidated restaurant payment-board builder.
 *
 * This module is intentionally React-free and pure so it can be exercised
 * under node jest (NODE_OPTIONS=--experimental-vm-modules):
 *   - `buildBoardInvoices(board)` turns ONE consolidated
 *     GET /api/restaurant/payment-board payload into the list of invoice
 *     cards the board renders, WITHOUT any per-table / per-room token fetch.
 *   - `getDegradedSlices(board)` reports which slices failed, so the UI can
 *     render a per-slice degraded state (retry) instead of silently hiding
 *     the active orders a failed slice would have hidden.
 *
 * It reproduces the invoice-building + board-merge logic that used to live in
 * Payment.jsx `loadPaymentBoard`, except the live-invoice source is the
 * `activeTokens` slice (active tokens + their items) instead of 2 requests
 * per table/room. The old per-token / per-item endpoints stay intact for the
 * other screens.
 */
import {
  expandBookings,
  getRoomBookingForDate,
  getRoomBookingReference,
  mergeBookingsWithRooms,
  normalizeRooms,
  todayISO,
} from "../components/Dashboard/stayoverUtils";

const normalizeInvoiceStatus = (value) => String(value || "").trim().toLowerCase();
const isPaidInvoice = (value) => normalizeInvoiceStatus(value) === "paid";
const isPostedToRoomInvoice = (value) => normalizeInvoiceStatus(value) === "posted to room";
const isSettledInvoice = (value) => isPaidInvoice(value) || isPostedToRoomInvoice(value);
const getReusableBill = (bill) => (bill && !isSettledInvoice(bill.invoiceStatus) ? bill : null);

const createSessionKey = (entityType, table, tokenId) =>
  tokenId
    ? `${String(entityType || "Table").toLowerCase()}:token:${Number(tokenId)}`
    : `${String(entityType || "Table").toLowerCase()}:table:${String(table || "unknown").trim()}`;

const createBoardCardKey = (invoice) =>
  createSessionKey(invoice?.entityType, invoice?.table, invoice?.tokenId);

/* Bills arrive from the consolidated slice with a MIX of camelCase keys
   (tokenId, gst, invoiceStatus — set by getBills' AS aliases) and snake_case
   keys (table_number, entity_type, customer_name, payment_method, …). The old
   board read camelCase only, so normalise every field here to be key-tolerant:
   one missing-shape can't blank a card out. */
const toBillInvoice = (bill) => ({
  table: bill.tableNumber ?? bill.table_number,
  tokenId: bill.tokenId || null,
  tokenCode: bill.tokenCode || null,
  waiterName: bill.waiter_name || bill.waiterName || "Waiter",
  items: [],
  subtotal: Number(bill.subtotal || 0),
  gst: Number(bill.gst || bill.tax_amount || 0),
  serviceCharge: Number((bill.serviceCharge ?? bill.service_charge) || 0),
  total: Number(bill.total || 0),
  discountAmount: Number((bill.discountAmount ?? bill.discount_amount) || 0),
  date: bill.created_at || new Date().toISOString(),
  entityType: bill.entityType ?? bill.entity_type ?? "Table",
  billId: bill.id,
  invoiceStatus: bill.invoiceStatus || "Generated",
  customerName: bill.customerName ?? bill.customer_name ?? "",
  phone: bill.phone || "",
  paymentMethod: bill.paymentMethod ?? bill.payment_method ?? "Cash",
  personCount: Math.max(1, Number(bill.split_count || bill.splitCount || 1)),
  splitCount: Math.max(1, Number(bill.split_count || bill.splitCount || 1)),
  postedToRoom: Boolean(bill.postedToRoom),
  postedRoomNumber: bill.postedRoomNumber || "",
  roomBookingId: bill.roomBookingId || null,
  roomBookingCode: bill.roomBookingCode || "",
  folioEntryId: bill.folioEntryId || null,
  sourceTableNumber: bill.sourceTableNumber || "",
  postedAt: bill.postedAt || null,
});

/* A slice that is present-but-errored (or missing entirely) counts as failed.
   The payload always carries `slices.<name>.ok`; when absent we treat the
   slice as ok so a payload without a `slices` block degrades to the old
   all-or-nothing shape rather than flagging everything. */
export const getDegradedSlices = (board) => {
  const flagMap = board?.slices;
  if (!flagMap || typeof flagMap !== "object") return [];
  return Object.keys(flagMap).filter((name) => flagMap[name] && flagMap[name].ok === false);
};

export const buildBoardInvoices = (board) => {
  const tables = Array.isArray(board?.tables) ? board.tables : [];
  const bills = Array.isArray(board?.bills) ? board.bills : [];
  const rooms = Array.isArray(board?.rooms) ? board.rooms : [];
  const bookings = Array.isArray(board?.bookings) ? board.bookings : [];
  const activeTokens = Array.isArray(board?.activeTokens) ? board.activeTokens : [];

  // Normalise to camelCase up front: the bills slice mixes camel keys (the
  // AS aliases: tokenId, gst, invoiceStatus) with snake keys (table_number,
  // entity_type, …). Every later lookup (card keys, related-bill join) and
  // toBillInvoice assume camelCase, so normalize once and read through it.
  const toBillShape = (bill) => ({
    ...bill,
    tableNumber: bill.tableNumber ?? bill.table_number ?? null,
    entityType: bill.entityType ?? bill.entity_type ?? "Table",
    customerName: bill.customerName ?? bill.customer_name ?? "",
    phone: bill.phone ?? "",
    paymentMethod: bill.paymentMethod ?? bill.payment_method ?? "Cash",
    serviceCharge: bill.serviceCharge ?? bill.service_charge ?? 0,
    discountAmount: bill.discountAmount ?? bill.discount_amount ?? 0,
    gst: bill.gst ?? bill.tax_amount ?? 0,
    invoiceStatus: bill.invoiceStatus ?? bill.payment_status ?? "Generated",
    split_count: bill.split_count ?? bill.splitCount ?? 1,
  });

  const normalizedBills = bills.map(toBillShape).sort(
    (a, b) => Number(b.id || 0) - Number(a.id || 0),
  );

  const latestBillByTable = new Map();
  normalizedBills.forEach((bill) => {
    const key = createBoardCardKey({
      entityType: bill.entityType || "Table",
      table: bill.tableNumber,
      tokenId: bill.tokenId || null,
    });
    if (!latestBillByTable.has(key)) {
      latestBillByTable.set(key, bill);
    }
  });

  // One active token per table/room ref — mirrors the old "fetch token by
  // table" result (the per-table endpoint returned at most the newest active
  // token for that ref).
  const activeTokenByRef = new Map();
  activeTokens.forEach((token) => {
    const ref = String(token.tableNumber || "").trim();
    if (ref && !activeTokenByRef.has(ref)) {
      activeTokenByRef.set(ref, token);
    }
  });

  const itemsForToken = (token) => {
    const tokenItems = Array.isArray(token?.items) ? token.items : [];
    if (!tokenItems.length) return null;
    return tokenItems.map((item) => ({
      id: item.id,
      name: item.item_name,
      qty: Number(item.qty || 0),
      rate: Number(item.rate || 0),
    }));
  };

  const buildLiveInvoice = ({ token, entityType, ref, roomRow, activeBooking }) => {
    const items = itemsForToken(token);
    if (items === null) return null; // no items -> not a live order (matches the old skip)

    const subtotal = items.reduce((sum, item) => sum + item.qty * item.rate, 0);
    const gst = subtotal * 0.05;
    const relatedBill = getReusableBill(
      latestBillByTable.get(createBoardCardKey({ entityType, table: ref })),
    );

    const base = {
      table: ref,
      tokenId: token.id,
      tokenCode: token.token_code || token.tokenCode || null,
      waiterName:
        entityType === "Room"
          ? "Room Service"
          : token.waiterName || token.waiter || "Waiter",
      items,
      subtotal,
      gst,
      total: subtotal + gst,
      discountAmount: Number(relatedBill?.discountAmount || 0),
      date: new Date().toISOString(),
      entityType,
      billId: relatedBill?.id || null,
      invoiceStatus: relatedBill?.invoiceStatus || null,
      customerName:
        entityType === "Room"
          ? relatedBill?.customerName || roomRow?.guest || activeBooking?.guestName || ""
          : relatedBill?.customerName || "",
      phone:
        entityType === "Room"
          ? relatedBill?.phone || activeBooking?.mobile || ""
          : relatedBill?.phone || "",
      paymentMethod: relatedBill?.paymentMethod || "Cash",
      personCount: Math.max(1, Number(relatedBill?.split_count || 1)),
      splitCount: Math.max(1, Number(relatedBill?.split_count || 1)),
    };

    if (entityType === "Room") {
      base.bookingId = activeBooking?.bookingId || null;
      base.bookingCode = activeBooking?.bookingCode || "";
    }
    return base;
  };

  const boardMap = new Map();

  const normalizedRooms = normalizeRooms(rooms);
  const mergedBookings = mergeBookingsWithRooms(expandBookings(bookings), normalizedRooms);
  const roomToday = todayISO();

  // Live table invoices: same loop as before, but the token+items come from
  // the activeTokens slice instead of two requests per table.
  tables.forEach((table) => {
    const tableName = String(table.number || table.name || "").trim();
    if (!tableName) return;
    const token = activeTokenByRef.get(tableName);
    if (!token) return;
    const invoice = buildLiveInvoice({ token, entityType: "Table", ref: tableName });
    if (invoice) boardMap.set(createBoardCardKey(invoice), { ...invoice, sourceType: "live" });
  });

  // Live room invoices for occupied rooms with an active booking.
  normalizedRooms.forEach((room) => {
    const roomRef = String(room.roomNo || room.roomNumber || "").trim();
    if (!roomRef) return;
    const activeBooking =
      getRoomBookingForDate(roomRef, roomToday, mergedBookings, false) ||
      getRoomBookingReference(roomRef, roomToday, mergedBookings);
    const roomStatus = String(room.status || room.hotelStatus || "").toLowerCase();
    if (!activeBooking || roomStatus !== "occupied") return;
    const token = activeTokenByRef.get(roomRef);
    if (!token) return;
    const invoice = buildLiveInvoice({
      token,
      entityType: "Room",
      ref: roomRef,
      roomRow: room,
      activeBooking,
    });
    if (invoice) boardMap.set(createBoardCardKey(invoice), { ...invoice, sourceType: "live" });
  });

  // Settled bills replace the live invoice for that card (move to the Bills
  // section); open bills are added as their own cards.
  normalizedBills.forEach((bill) => {
    const invoice = { ...toBillInvoice(bill), sourceType: "bill" };
    const cardKey = createBoardCardKey(invoice);
    const existing = boardMap.get(cardKey);
    if (!existing || isSettledInvoice(invoice.invoiceStatus)) {
      boardMap.set(cardKey, invoice);
    }
  });

  const invoices = Array.from(boardMap.values())
    .filter((row) => !isSettledInvoice(row.invoiceStatus))
    .sort((a, b) => {
      const aTime = new Date(a.date || 0).getTime();
      const bTime = new Date(b.date || 0).getTime();
      return bTime - aTime;
    });

  return { invoices, degradedSlices: getDegradedSlices(board) };
};
