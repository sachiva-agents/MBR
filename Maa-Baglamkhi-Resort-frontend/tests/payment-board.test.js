/**
 * HAG-48 — restaurant payment-board perf + resilience proof.
 *
 * Two bars:
 *   (A) PERFORMANCE: the consolidated load issues ONE request for the whole
 *       board, where the legacy fan-out (per-table + per-room token & item
 *       lookups) issued 64 for the 20-table / 10-occupied-room scenario.
 *   (B) RESILIENCE: a failed slice must NOT silently hide the active orders
 *       from the other slices — the pure builder reports the degraded slice(s)
 *       and still returns every card the surviving slices produce.
 *
 * Everything here is node-jest (NODE_OPTIONS=--experimental-vm-modules): the
 * pure builder has no React, and the service call is counted through a mocked
 * axios instance. No component render, no network.
 *
 * Fixtures are shaped like the REAL slices:
 *   - bills      = getBills' SELECT verbatim (camel tokenId/gst/invoiceStatus
 *                  from the AS aliases, snake table_number/entity_type/...)
 *   - bookings   = fetchAllBookingsRows (rooms / check_in / booking_status)
 *   - activeTokens = loadActiveTokensSlice (camel tokenCode/tableNumber/waiterName
 *                  + embedded items[])
 * The room booking spans the real todayISO() because the builder matches
 * occupied rooms against the actual run date.
 */
import { jest } from "@jest/globals";

// Count every HTTP request the board makes through the (mocked) axios instance.
const apiMock = {
  get: jest.fn(),
  post: jest.fn(),
  put: jest.fn(),
  delete: jest.fn(),
};

jest.unstable_mockModule("../src/api.js", () => ({
  default: apiMock,
}));

const { restaurantService } = await import("../src/services/restaurantService.js");
const { buildBoardInvoices, getDegradedSlices } = await import("../src/utils/paymentBoard.js");
const { addDays, todayISO } = await import("../src/components/Dashboard/stayoverUtils.js");

/**
 * Legacy behaviour replica — the pre-HAG-48 `loadPaymentBoard` shape: 4 base
 * requests (tables, bills, housekeeping, all-bookings) plus two requests per
 * open table/room (an active-token lookup + its item list). This is what the
 * 64-request figure is measured against; it is a faithful count, not live code.
 */
const legacyBoardRequestCount = (tableCount, roomCount) => 4 + tableCount * 2 + roomCount * 2;

const makeTable = (n) => ({ id: n, number: String(n), status: "available" });
const makeToken = (id, tableNumber, items) => ({
  id,
  tokenCode: `TK${id}`,
  tableNumber,
  waiterName: "Ravi",
  status: "active",
  created_at: "2026-12-16T10:00:00Z",
  items,
});
const makeItem = (id, name, qty, rate) => ({
  id,
  item_name: name,
  qty,
  rate,
  created_at: "2026-12-16T10:05:00Z",
});
const makeRoom = (roomNo) => ({ id: roomNo, roomNo, status: "occupied", guest: "A. Guest" });

const SCENARIO_TABLES = 20;
const SCENARIO_ROOMS = 10;

describe("HAG-48 board request budget (perf)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test("the legacy fan-out is 64 requests for 20 tables + 10 occupied rooms", () => {
    expect(legacyBoardRequestCount(SCENARIO_TABLES, SCENARIO_ROOMS)).toBe(64);
  });

  test("the consolidated load is a single request (<= 4), not 64", async () => {
    apiMock.get.mockResolvedValueOnce({
      data: { slices: {}, tables: [], bills: [], rooms: [], bookings: [], activeTokens: [] },
    });

    await restaurantService.getPaymentBoard();

    // Exactly ONE network call, and it is the consolidated endpoint.
    expect(apiMock.get).toHaveBeenCalledTimes(1);
    expect(apiMock.get).toHaveBeenCalledWith("/restaurant/payment-board");
    expect(apiMock.get.mock.calls.length).toBeLessThanOrEqual(4);
    expect(legacyBoardRequestCount(SCENARIO_TABLES, SCENARIO_ROOMS)).toBeGreaterThanOrEqual(
      apiMock.get.mock.calls.length,
    );
  });
});

describe("HAG-48 board build + resilience", () => {
  const today = todayISO();

  // A board where every source loaded fine. Token ids 50/51/52 are the live
  // orders; the bills carry tokenId null so their card keys never collide with
  // the live-order card keys (matching how a walk-in bill has no token).
  const okBoard = () => ({
    slices: {
      tables: { ok: true, error: null },
      bills: { ok: true, error: null },
      rooms: { ok: true, error: null },
      bookings: { ok: true, error: null },
      activeTokens: { ok: true, error: null },
    },
    tables: [makeTable(1), makeTable(2)],
    bills: [
      {
        id: 101,
        table_number: "7",
        tokenId: null,
        entity_type: "table",
        waiter_name: "Ravi",
        customer_name: "A. Guest",
        phone: "+919000000001",
        subtotal: 200,
        service_charge: 0,
        gst: 10,
        total: 210,
        discount_amount: 0,
        payment_method: "Cash",
        invoiceStatus: "unpaid",
        split_count: 1,
        created_at: "2026-12-16T11:00:00Z",
      },
      {
        id: 102,
        table_number: "8",
        entity_type: "table",
        subtotal: 150,
        gst: 7,
        total: 157,
        invoiceStatus: "paid", // settled -> filtered out of open cards
        split_count: 1,
        created_at: "2026-12-16T09:00:00Z",
      },
    ],
    rooms: [makeRoom("101")],
    bookings: [
      {
        bookingId: 7,
        bookingCode: "BK-7",
        guest_name: "A. Guest",
        mobile: "+919000000001",
        check_in: addDays(today, -2),
        check_out: addDays(today, 2),
        booking_status: "checked in",
        rooms: "101",
      },
    ],
    activeTokens: [
      makeToken(50, "1", [makeItem(1, "Poha", 2, 120), makeItem(2, "Chai", 1, 30)]),
      makeToken(51, "2", [makeItem(3, "Dosa", 1, 90)]),
      makeToken(52, "101", [makeItem(4, "Butter Milk", 2, 60)]),
    ],
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  test("an all-ok board builds live + bill cards and reports no degraded slices", () => {
    const { invoices, degradedSlices } = buildBoardInvoices(okBoard());

    expect(degradedSlices).toEqual([]);
    // Live orders: two open tables + one occupied room.
    const live = invoices
      .filter((i) => i.sourceType === "live")
      .map((i) => `${i.entityType}:${i.table}`)
      .sort();
    expect(live).toEqual(["Room:101", "Table:1", "Table:2"]);
    // The open bill (table 7, no token) shows as its own card; the paid one
    // (table 8) is filtered out of the open-cards board.
    expect(invoices.some((i) => i.sourceType === "bill" && i.table === "7")).toBe(true);
    expect(invoices.some((i) => i.table === "8")).toBe(false);
  });

  test("a failed activeTokens slice stays visible: it is reported degraded, not hidden, and the other slices still build", () => {
    const board = okBoard();
    // Simulate the activeTokens source erroring out (e.g., the token_items
    // query blew up). The payload carries the flag and an empty array.
    board.slices.activeTokens = { ok: false, error: "ER_QUERY" };
    board.activeTokens = [];

    const { invoices, degradedSlices } = buildBoardInvoices(board);

    // The failure is surfaced, not swallowed.
    expect(degradedSlices).toContain("activeTokens");
    expect(getDegradedSlices(board)).toEqual(["activeTokens"]);

    // Crucially, the surviving slices still render: the open bill card is
    // there, and nothing else silently vanished behind a full-board error.
    expect(invoices.some((i) => i.sourceType === "bill" && i.table === "7")).toBe(true);
    // The live orders that WOULD have come from activeTokens are absent —
    // but that is a VISIBLE degraded slice, not a silent empty board.
    expect(invoices.filter((i) => i.sourceType === "live")).toEqual([]);
  });

  test("a failed bills slice still leaves the live orders visible", () => {
    const board = okBoard();
    board.slices.bills = { ok: false, error: "ER_DUCKDB" };
    board.bills = [];

    const { invoices, degradedSlices } = buildBoardInvoices(board);

    expect(degradedSlices).toContain("bills");
    // The live table/room orders are independent of the bills slice and survive.
    expect(invoices.filter((i) => i.sourceType === "live").length).toBe(3);
  });

  test("every slice failing reports all of them and yields an empty (but not crashed) build", () => {
    const board = okBoard();
    for (const name of Object.keys(board.slices)) {
      board.slices[name] = { ok: false, error: "down" };
    }
    board.tables = [];
    board.bills = [];
    board.rooms = [];
    board.bookings = [];
    board.activeTokens = [];

    const { invoices, degradedSlices } = buildBoardInvoices(board);

    expect(invoices).toEqual([]);
    expect([...degradedSlices].sort()).toEqual(
      ["activeTokens", "bills", "bookings", "rooms", "tables"].sort(),
    );
  });
});
