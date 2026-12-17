/**
 * HAG-48 — consolidated restaurant payment-board load.
 *
 * ONE endpoint replaces the board's per-entity fan-out (per-table token lookups
 * + per-room token lookups, 64 requests for 20 tables / 10 occupied rooms):
 *
 *   GET /api/restaurant/payment-board
 *   -> {
 *        slices: { tables, bills, rooms, bookings, activeTokens },
 *        tables, bills, rooms, bookings, activeTokens: [...]
 *      }
 *
 * Every slice carries its OWN ok/error flag (slices.<name> = { ok, error }):
 * one failing source must NOT hide the other slices or the active orders on
 * the board — the frontend renders a per-slice degraded state with a retry,
 * never a silent empty board.
 *
 * Additive only (HAG-48 rule): the old per-token / per-item / per-bill /
 * per-room endpoints stay untouched; this controller only READS.
 *
 * Scoping mirrors the individual endpoints:
 *   - bills: same SELECT as getBills (latest 200, newest first), waiter-scoped
 *     to the actor's own bills exactly like GET /restaurant/bills.
 *   - activeTokens: the board's live-order source (active tokens + their items
 *     in one query-set). The per-table /token/items read is waiter-agnostic
 *     (tokenController denies writes only, reads are open to service roles),
 *     so no waiter scoping is applied here either.
 *   - rooms: the housekeeping room list (same source as GET /housekeeping);
 *     bookings: the active hotel booking rows (same source as
 *     GET /hotel/all-bookings) — the two together drive the occupied-room
 *     slice on the frontend.
 */
const db = require("../config/db");
const Housekeeping = require("../models/Housekeeping");
const { getRequestActor, isWaiterActor, namesMatch } = require("../utils/requestActor");
const restaurantController = require("./restaurantController");
const bookingController = require("./bookingController");

const TOKEN_OPEN_STATUS = "active";

/* Bills slice: getBills' SELECT VERBATIM (same row keys the board already
   consumes from GET /restaurant/bills — do not alias them away) + the same
   waiter scoping. No date filter: the board always wants the latest bills,
   newest first, which is getBills' default ordering too. */
const loadBillsSlice = async (req) => {
  const [rows] = await db.query(
    `
      SELECT
        b.id,
        b.table_number,
        b.token_id AS tokenId,
        b.entity_type,
        b.waiter_name,
        b.customer_name,
        b.phone,
        b.subtotal,
        b.service_charge,
        b.tax_amount AS gst,
        b.total,
        b.discount_amount,
        b.payment_method,
        b.payment_status AS invoiceStatus,
        b.split_no,
        b.split_count,
        b.paid_at,
        b.created_at
      FROM bills b
      LEFT JOIN tokens t ON t.id = b.token_id
      ORDER BY b.created_at DESC
      LIMIT 200
    `
  );
  const actor = getRequestActor(req);
  if (isWaiterActor(actor) && actor.name) {
    return rows.filter((row) => namesMatch(row.waiter_name, actor.name));
  }
  return rows;
};

/* Active tokens + their item lists in a single query-set.
   Unscoped on purpose: the board's legacy per-table reads
   (/token/table/N + /token/items/ID) are waiter-agnostic — the deny check in
   tokenController reads `record.waiter`, which the live v4 token row does not
   carry (the column is `waiter_name`), so every service role sees every
   active token today. Scoping here would HIDE other waiters' active orders
   from the board, which is exactly the silent-hide failure this card fixes. */
const loadActiveTokensSlice = async () => {
  const [tokens] = await db.query(
    `
      SELECT id, token_code AS tokenCode, table_number AS tableNumber,
             waiter_name AS waiterName, status, created_at
      FROM tokens
      WHERE status = ?
      ORDER BY id DESC
    `,
    [TOKEN_OPEN_STATUS]
  );
  const tokenIds = tokens.map((t) => t.id);
  let itemsByToken = new Map();
  if (tokenIds.length) {
    const [items] = await db.query(
      `
        SELECT token_id, id, item_name, qty, rate, created_at
        FROM token_items
        WHERE token_id IN (?)
        ORDER BY token_id, id
      `,
      [tokenIds]
    );
    for (const item of items) {
      const key = item.token_id;
      if (!itemsByToken.has(key)) itemsByToken.set(key, []);
      itemsByToken.get(key).push({
        id: item.id,
        item_name: item.item_name,
        qty: item.qty,
        rate: item.rate,
        created_at: item.created_at,
      });
    }
  }
  return tokens.map((t) => ({ ...t, items: itemsByToken.get(t.id) || [] }));
};

/* Housekeeping room list — same callback-style model the /housekeeping route
   uses. That route's `bootstrap` middleware lazily ensureSchemas the tables on
   EVERY request, so do the same here: a floor that has never hit
   /housekeeping yet still returns a good rooms slice (fresh-install parity).
   Errors reject so the slice is reported degraded, not quietly empty. */
const loadRoomsSlice = async () => {
  await Housekeeping.ensureSchema();
  const { ensureSchema: ensureCompletedCleaningLogSchema } = require("../models/CompletedCleaningLogModel");
  await ensureCompletedCleaningLogSchema();
  const rooms = await new Promise((resolve, reject) => {
    Housekeeping.getAllRooms((err, results) => {
      if (err) return reject(err);
      resolve(Array.isArray(results) ? results : []);
    });
  });
  return rooms;
};

/* Resolve one slice to { ok, data, error } without ever rejecting. */
const settleSlice = (name, promise) =>
  promise.then(
    (data) => ({ name, ok: true, data: Array.isArray(data) ? data : [], error: null }),
    (err) => ({ name, ok: false, data: [], error: String(err?.message || err) })
  );

exports.getPaymentBoard = async (req, res) => {
  const settled = await Promise.all([
    settleSlice("tables", restaurantController.getMergedTableRows()),
    ...(req.query?.scope === "tables" ? [] : [
      settleSlice("bills", loadBillsSlice(req)),
      settleSlice("rooms", loadRoomsSlice()),
      settleSlice("bookings", bookingController.fetchAllBookingsRows()),
    ]),
    settleSlice("activeTokens", loadActiveTokensSlice()),
  ]);

  const payload = {
    slices: {},
    tables: [],
    bills: [],
    rooms: [],
    bookings: [],
    activeTokens: [],
  };
  for (const slice of settled) {
    payload.slices[slice.name] = { ok: slice.ok, error: slice.error };
    if (slice.ok) payload[slice.name] = slice.data;
  }

  res.json(payload);
};
