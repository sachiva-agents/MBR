# HAG-48 — Restaurant payment screen perf + resilience

**Card:** 64-API-request board load → consolidated endpoint; a failed API request must not silently hide active orders.
**Assignee:** ron (temp) · `worker-hag48-perf`
**Floor:** scratch DB `hotel_management_hag48` @ `http://127.0.0.1:5048`, clean-room `node initialize.js` + muted boot (`WHATSAPP_OUTBOUND_DISABLED=1`).

---

## 1. The two fixes

### Fix A — performance: 64 requests → 1

The legacy `Payment.jsx` `loadPaymentBoard` fanned out:

| Source | Requests (20 tables + 10 occupied rooms) |
|---|---|
| base (tables, bills, housekeeping, all-bookings) | 4 |
| per table: `GET /token/table/N` + `GET /token/items/:id` | 20 × 2 = 40 |
| per occupied room: same two calls | 10 × 2 = 20 |
| **total** | **64** |

**New: one additive endpoint** `GET /api/restaurant/payment-board` (`src/controller/restaurantPaymentBoardController.js`, one route line in the READ section of `restaurantRoutes.js`) returns the whole board in a single query-set:

```
{
  slices: { tables, bills, rooms, bookings, activeTokens: { ok, error } },
  tables: [...], bills: [...], rooms: [...], bookings: [...], activeTokens: [{ ...token, items: [...] }]
}
```

- **tables** — `restaurantController.getMergedTableRows` (exported, behavior unchanged): the same merged source as `GET /tables`.
- **bills** — `getBills`' SELECT **verbatim** (same camel/snake mix the board already consumed) + the same waiter scoping (`namesMatch`).
- **rooms** — `Housekeeping.ensureSchema()` + `CompletedCleaningLogModel.ensureSchema()` + `getAllRooms` (same lazy-bootstrap the `/housekeeping` route does per request, so a fresh floor still returns a good slice).
- **bookings** — `bookingController.fetchAllBookingsRows` (additive export; `getAllBookings` now delegates to it, behavior identical).
- **activeTokens** — ALL active tokens + their `token_items` in one `IN (?)` batch (replaces the 30 per-table/per-room token+items calls). Intentionally **unscoped**: the legacy per-table reads are waiter-agnostic (the token deny-check reads a `waiter` column the live v4 token row doesn't have — it's `waiter_name`), so scoping here would have hidden other waiters' active orders: the exact silent-hide this card kills.

Frontend: `restaurantService.getPaymentBoard()` → `src/utils/paymentBoard.js` (React-free pure builder, `buildBoardInvoices(board)` + `getDegradedSlices(board)`). `Payment.jsx` now makes **1 request on mount** (also folding the chargeable-rooms into the same payload — the old mount was 3 requests). **Board request count: 64 → 1 (target ≤ 4).**

Old per-token / per-item / per-bill / per-room endpoints are all **INTACT** — verified live on the floor:

```
200 /api/restaurant/tables        200 /api/restaurant/bills
200 /api/token/table/1            200 /api/token/table/101
200 /api/hotel/all-bookings       200 /api/restaurant/payment-board
```

### Fix B — resilience: a failed slice degrades, never hides

- Backend: each slice settles independently (`settleSlice` — a slice error sets `slices.<name>.ok=false` + `error`, never rejects the whole response). One bad source ⇒ a degraded slice flag, the other four still arrive.
- Frontend (`Payment.jsx` + `PaymentBills.jsx`):
  - **partial failure** → per-slice amber banner listing the failed slices + **Reload**; every card the surviving slices produce still renders.
  - **total failure** → rose banner + **Retry**; the last-good `invoiceCards` are **kept** (previously every `catch` did `setInvoiceCards([])` / wiped bills → the board silently went empty).
  - `PaymentBills.jsx` mount fetch: the two slices now settle independently — a failed rooms fetch no longer wipes the bill list and vice versa; last-good data is kept and a **Reload** affordance shows.

---

## 2. Proof bar

### Jest — `Maa-Baglamkhi-Resort-frontend/tests/payment-board.test.js` (6/6 pass)

Run: `NODE_OPTIONS=--experimental-vm-modules npx jest tests/payment-board.test.js --runInBand`

| # | Test | Proves |
|---|---|---|
| 1 | legacy fan-out replica = 64 (4 + 20×2 + 10×2) | the "before" figure |
| 2 | `getPaymentBoard()` issues exactly **1** call to `/restaurant/payment-board` (≤ 4) | the "after" figure |
| 3 | all-ok board builds the 3 live cards (2 tables + 1 occupied room) + the open bill card; settled bills filtered | parity with legacy build |
| 4 | **mocked slice failure** (`activeTokens` ok:false) → `degradedSlices` reports it, the bill card **still builds** | failed slice ≠ hidden orders |
| 5 | mocked `bills` failure → all 3 live orders **still build** | symmetric |
| 6 | all slices failing → all 5 reported, empty (not crashed) build | total-degrade contract |

Fixtures are shaped exactly like the real slices (verified key-by-key against the live floor: bills = `getBills`' verbatim camel/snake mix; bookings = `fetchAllBookingsRows`; tokens = the camel token + embedded `items`). Existing frontend suites re-run clean (`restaurant-service`, `frontend-services`, `frontend-utils`: 18/18). Vite production build: exit 0.

### Backend chain (all on the scratch floor, 0-fail)

| Suite | Result |
|---|---|
| `test/api-routes.test.js` | **516 pass / 0 fail / 14 skip** — 515 baseline + my one new route, recorded in the regenerated `test/reports/api-routes.json` |
| `test/lifecycle.test.js` | 120 pass / 0 fail |
| `test/write-probe.test.js` | 55 pass / 0 fail |
| `test/scenarios.test.js` | 182 pass / 0 fail (S1–S13) |

### Collation audit (post-boot, full floor)

`information_schema.tables` for `hotel_management_hag48`: **127/127 `utf8mb4_unicode_ci`, 0 non-conforming** — including the lazily boot-created housekeeping tables (the init-only subset is not the check; this is the full post-boot floor).

### Live floor proof

`GET /api/restaurant/payment-board` → 200, all five slices `{ok:true}`; bill-row keys confirmed (`id, table_number, tokenId, entity_type, waiter_name, customer_name, phone, subtotal, service_charge, gst, total, discount_amount, payment_method, invoiceStatus, split_no, split_count, paid_at, created_at`) — which is why the builder's `toBillInvoice` is key-tolerant (`table_number`/`tableNumber` etc.).

---

## 3. Additive-scope list (commit scope)

**New:**
- `Maa-Baglamkhi-Resort-Backend/src/controller/restaurantPaymentBoardController.js`
- `Maa-Baglamkhi-Resort-frontend/src/utils/paymentBoard.js`
- `Maa-Baglamkhi-Resort-frontend/tests/payment-board.test.js`

**Modified (additive hunks only):**
- `restaurantRoutes.js` — +1 require, +1 `router.get("/payment-board", …)` in the READ section
- `restaurantController.js` — +`module.exports.getMergedTableRows` (5 lines)
- `bookingController.js` — extract `/all-bookings` query into `exports.fetchAllBookingsRows`; `getAllBookings` delegates (query text byte-identical)
- `restaurantService.js` — +`getPaymentBoard()`
- `Payment.jsx` — `loadPaymentBoard` consolidated, per-slice degraded banners + retry, keep-last-good on total failure
- `PaymentBills.jsx` — per-slice settle of the mount fetch, error state + Reload, no total wipe
- `test/reports/api-routes.json` — regenerated by the routes sweep (new route entry; the `body` snapshot drift is expected on the empty scratch floor and committed per repo convention)

**Zero** pdf/baseline/print artifacts in scope; prod DBs untouched; all boots muted (no real WhatsApp sends).
