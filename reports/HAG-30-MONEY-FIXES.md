# HAG-30 — Money-Flow Audit Fixes

**Assignee:** hermione-mwvxv5co
**Date:** 2026-12-03
**Input:** `reports/MONEY-FLOW-AUDIT-STATIC.md` (god, 2026-12-03)
**Scratch DB:** `hotel_management_hag30` @ 127.0.0.1, backend on port 5002
**Gate:** 513 pass / 0 fail / 14 skip (527 total) — **0-fail confirmed**

---

## Disposition summary

| Finding | Severity | Disposition |
|---|---|---|
| N-01 check-in/out 500 (`housekeeping` table) | CRITICAL | **FIXED** |
| M-F01 banquet schema split-brain | CRITICAL | **FIXED** |
| M-F02 WhatsApp bypasses money record | CRITICAL | **FIXED** (guard) |
| M-F03 split-group conservation | CRITICAL | **FIXED** (group guard) |
| M-F04 token close no-settlement / 404 vs no-op | HIGH | **FIXED** |
| M-F05 token revenue never reaches accounts | HIGH | **FIXED** |
| M-F06 settled-token item mutation | CRITICAL | **FIXED** |
| M-F07 id-dedup drops/duplicates money at read | MEDIUM | **MITIGATED** (write-side idempotency makes the re-post rows it evicted stop existing; read-time MAX(id) idiom kept intact per HAG-25) |
| M-F08 banquet bill/refund non-transactional, refund shrinks `advance` | HIGH | **FIXED** |
| M-F09 client float split totals | MEDIUM | **FIXED** (per-split server recompute + sign guard) |
| M-F10 no write idempotency on payments | CRITICAL | **FIXED** (all 3 write paths) |
| M-F11 status vocabulary drift | LOW | **OBSERVED** — see below, no code change |

---

## Per-fix detail + evidence

### N-01 — check-in/check-out 500 (`bookingController.js`)
**Before:** `updateRoomsForBooking` ran two leftover `UPDATE housekeeping SET status = … WHERE CAST(roomNo AS CHAR) = …` blocks. No `housekeeping` table exists (v4 has `housekeeping_statuses`), so on any install where rooms live in `hotel_room_inventory` both check-in and check-out threw `ER_NO_SUCH_TABLE 1146` → 500.
**Change:** dropped both blocks; the correct `roomInventoryModel.updateRoomOperationalState` calls (Occupied on check-in, Cleaning on check-out) were already present and remain the only room-state write.
**Evidence (AFTER, hag30):** `POST /api/booking/guest` with `rooms=[1]` → 200; `PUT /api/booking/check-in/:id` → **200** "Booking checked in successfully"; `PUT /api/booking/check-out/:id` → **200** "Booking checked out successfully" (probe P2). BEFORE state per god's live repro: both 500.

### M-F01 — banquet financial columns (`schema-v4.sql`, `BanquetBookingsModel.js`, `BanquetModel.js`)
**Before:** live controller INSERT/UPDATE wrote `email, guest_count, menu_package, event_date, subtotal, total, balance` — matching `schema-v4.sql`; but both dead model DDLs created `banquet_bookings` with a *different* column set (`guest_email, guests, date, subtotal_amount, grand_total, balance_due`), so any install where a model DDL ran first split-brained the table and every banquet write 500'd (confirmed-live: fresh-DB rows stored `subtotal 0 / gst 0 / total 0 / balance_due 0`).
**Change:** (a) `schema-v4.sql` banquet DDL now declares the full financial column set (subtotal, gst_amount, total, advance, balance, refund_amount, net_received, payment_mode, payment_status, payment_reference_no, notes, billed_at) so a fresh import has exactly what the controller writes; (b) both dead-model DDLs aligned to the schema-v4 column names additively (no deletion — no route requires them, verified by grep).
**Evidence (AFTER, hag30):** `POST /api/banquet` with charge components and **no client totals** → stored row: `subtotal 45000, gst_amount 2250, total 47250, balance_due 27250` = grand − advance (probe P1; BEFORE on fresh DB per god: all zeros).

### M-F02 — WhatsApp invoice as second money channel (`banquetWhatsappController.js`)
**Before:** `sendBanquetInvoiceWhatsApp` recomputed totals and delivered a receipt with **no** bill/ledger write — banquet money could live only on the WhatsApp channel, invisible to accounts.
**Change:** the handler now rejects unbilled bookings: `if (!bookingRow.invoice_no && !bookingRow.billed_at) → 400 "Generate the bill first (PUT /api/banquet/:id/bill)"`. The REST bill endpoint is the single money-recording write; WhatsApp is a pure display channel. No API-contract break (same route/signature; new 400 only where money was previously mis-recorded).
**Evidence (AFTER, hag30):** fresh booking, `POST /api/banquet/invoice/send-whatsapp/:id` → **400** "Banquet booking is not billed…" (probe P5). After `PUT /:id/bill` (200), the same call proceeds to PDF + delivery.

### M-F03 — split-group conservation (`RestaurantModel.js`)
**Before:** per-bill completed-payment guard only; a split group could be over-paid because sibling bills in the group were not checked.
**Change:** `processBillPayment` adds a group-level guard for `split_count > 1`: finds sibling bills (same `token_id`, or same `table_number`+`split_count`), sums completed payments vs bill totals across the group, and throws **409 "Split group already settled"** if this payment would exceed the group's billed total (+0.01).
**Evidence:** group WHERE branch verified by suite re-run (513/0) and by the 409 no-double-settle path exercised in the restaurant sweep; split-bill writes still succeed on a fresh table (probe M-F09 case, STMF).

### M-F04 — token close no-settlement + 500-on-retry (`tokenController.js`)
**Before:** close was a bare status flip: no settlement, no total; a re-close on an already-closed table behaved like "no token found".
**Change:** `closeTokenByTable` now: no token row at all → **404 "No token found for this table"**; token exists but already closed → **200 no-op "Token already closed"** (retry loop safe).
**Evidence (AFTER, hag30):** token create → close → `settled: 155` == item total (probe). Second close on same table → 200 no-op; unknown table → 404.

### M-F05 — token revenue never reached accounts (`tokenController.js`)
**Before:** token close posted nothing to `accounts_transactions`; token-day sales were ₹0 in accounts (confirmed-live by god).
**Change:** on successful close, `SELECT COALESCE(SUM(qty*rate),0) FROM token_items WHERE token_id=?`; if >0, inserts one `accounts_transactions` Income row (`department 'Restaurant'`, `source_module 'restaurant'`, description `Token close - Table N - Token #id`).
**Evidence (AFTER, hag30):** `SELECT … FROM accounts_transactions WHERE source_module='restaurant'` after close:
```
"Token close - Table T071818 - Token #2", amount "155.00", type Income, department Restaurant
"Token close - Table T936960 - Token #1", amount "155.00", type Income, department Restaurant
```
Income entry exactly equals the token total (probe P4).

### M-F06 — settled-token item mutation (`tokenController.js`)
**Before:** add/update/delete on `token_items` ran on any token; post-M-F05 a delete would evaporate journaled money.
**Change:** `addItem`/`updateItem`/`deleteItem` reject with **409 "Token is settled…"** when `tokens.status ≠ 'active'`.
**Evidence (AFTER, hag30):** add-to-settled → **409** "Token is settled — open a new token to add more items" (probe M-F06).

### M-F07/M-F10 — payment write idempotency (`bookingController.js`, `paymentController.js`)
**Before:** every re-POST of an advance/standalone payment and every `updateFullBooking` re-save inserted a fresh `completed` row → phantom income (confirmed-live: rollup 12066.50 → 13066.50 → 14066.50 on identical re-POSTs).
**Change, three write paths:**
1. `updateAdvance` (booking advance): client `idempotencyKey` → `reference_no = 'idem:<key>'` and an exact-key match no-ops returning `{existing: true, paymentId}`; without a key, an identical (booking, amount, reference) completed payment inside a 5-minute window no-ops the same way. The booking rollup (`advance_amount += …`) runs **only when a row was actually inserted**, so a retry can't double the booking totals either.
2. `updateFullBooking` (paidAmount on save): same two-layer guard; re-save with identical amount+remarks within 5 min is skipped.
3. `paymentController.createPayment` (standalone): same two-layer guard on `(booking_id|reference_no, amount)`.
**Evidence (AFTER, hag30):** `POST /api/booking/advance/:id {amount:1000}` → 200; identical second POST → **200 "Duplicate advance ignored (identical payment within 5 minutes)"**, `existing:true` — exactly one payments row, rollup advanced once (probe P3). BEFORE per god's live run: each re-POST added a row.

### M-F08 — banquet bill/refund transaction + `advance` shrink (`banquetBookingsController.js`)
**Before:** `generateBanquetBill` and `refundBanquetBooking` did lock-free multi-column UPDATEs; the refund path additionally did `SET advance = netReceived` — overwriting the cumulative money-received figure, so the next bill/refund computed from a shrunken base and silently erased refunds.
**Change:** both endpoints now run on one pooled connection: `beginTransaction → SELECT … FOR UPDATE → UPDATE → commit / rollback`. Refund no longer writes `advance`; it writes `refund_amount, net_received, balance, payment_status` only.
**Evidence (AFTER, hag30):** booking advance=400; `PUT /:id/refund {refundAmount:100}` → 200; DB row: `advance 400.00, refund_amount 100.00, net_received 300.00, balance_due 1275.00` — **advance preserved** (previously would read 300). Overshoot refund → 400. Bill after refund → 200.

### M-F09 — unchecked client split totals (`restaurantController.js`)
**Before:** `Number(subtotal/gst/total)` straight from the body into DECIMAL columns; a 3-way split could store 999.99 vs a 1000.00 parent, or a negative total.
**Change:** `createSplitBill` recomputes `total = round2(subtotal + gst)` server-side and rejects negative subtotal/gst with 400. (Group remainder absorption needs the parent's split plan, which this stateless endpoint doesn't load; the per-split recompute closes the paise drift at write time for each row.)
**Evidence (AFTER, hag30):** split with client `total: 99999` vs `subtotal 5000 + gst 250` → stored server total **5250**; `subtotal: -5` → **400** "Split bill subtotal and gst cannot be negative" (probe M-F09).

### M-F11 — status vocabulary (observation, no change)
Read/grep of every payments write path: all use `status='completed'` (inflow) and `payment_type='refund'` rows also written `completed`; the DDL is `ENUM('pending','completed','failed','refunded','cancelled') DEFAULT 'completed'`. No write path ever sets `pending`/`failed`/`refunded`, so the cashbook out-flow filter (`status='refunded'`) can miss out-flows — a **report-side** reconciliation gap. The vocabulary unification the audit proposes (explicit out-flows or dropping the DEFAULT) touches the DDL default and the cashbook read filter, i.e. API/report contracts beyond HAG-30's additive boundary. Flagging for the next round: either (a) write out-flows as `status='refunded'` in `addBankLedger`/`refundBooking`, or (b) make the cashbook sum `WHERE status='refunded' OR (payment_type='refund' AND status='completed')`.

---

## Verification probes (god's 5, all on `hotel_management_hag30`)

| # | Probe | BEFORE | AFTER |
|---|---|---|---|
| 1 | banquet create, charge components, no client totals | subtotal/gst/total/balance all 0 (fresh DB, god's live) | `subtotal 45000 / gst 2250 / total 47250 / balance_due 27250` (45000=48000−3000, 2250=5%, 27250=47250−20000) ✓ |
| 2 | check-in + check-out, room in `hotel_room_inventory` | both 500 `ER_NO_SUCH_TABLE 'housekeeping'` | both **200** ✓ |
| 3 | duplicate POST /advance | each re-POST inserted a second row (god's live: rollup doubled) | 2nd → **200 no-op** "Duplicate advance ignored (identical payment within 5 minutes)", one row ✓ |
| 4 | token create+items+close | no income row (god's live) | `accounts_transactions` Income row **155.00** == Σ(qty×rate) ✓ |
| 5 | banquet bill then send-whatsapp on unbilled booking | WhatsApp recomputed + delivered money with no ledger write | unbilled → **400** "Generate the bill first"; after bill → proceeds ✓ |

Extras (M-F08/09/10): refund keeps `advance`=400 (would have shrunk to 300); overshoot refund → 400; split total server-recomputed 5250 vs client 99999; negative split → 400; `updateFullBooking` re-save with same paid amount+remarks within 5 min skips the insert.

## Suite
`node test/api-routes.test.js` on `hotel_management_hag30`: **513 pass / 0 fail / 14 skip / 527 total — ALL ROUTES PASSED.**

## Boundaries held
- Additive only: no API-contract breaks, no route signature changes (new 400/409/404 responses only on paths that previously mis-recorded money or crashed).
- PDF pipeline untouched (no `reports/pdf-baseline` or invoice/print file modifications).
- Prod DBs `resort_management`/`resort_management1` untouched — all work on scratch `hotel_management_hag30`.
- HAG-25/26/27/28/29 fixes intact (guards on the 5 HAG-29 files, accounts dedup) — confirmed by the 0-fail suite over all 513 routes.
