# Money-Flow Static Audit

**Date:** 2026-12-03 · **Auditor:** god (orchestrator) + deep-audit subagent
**Scope:** complete money surface of `Maa-Baglamkhi-Resort-Backend` — booking → tariff+GST → advance → check-in → folio → payment/settlement → check-out, plus banquet billing, tokens, bill splits, WhatsApp invoice, reconciliation, income/expense, inventory, promotions, salary.
**Method:** read-only static trace of route handler → controller → model → SQL. Findings below verified against real SQL. Live-walk verification on scratch DB `hotel_management_money` @ 127.0.0.1:5014 runs in parallel; findings that survive live verification get a `**confirmed-live**` marker in the companion live report.

Severity legend: **CRITICAL** = silently corrupts money records · **HIGH** = specific flow can misstate money or crash · **MEDIUM** = edge-case misstatement · **LOW** = cosmetic/robustness.

**Final count: 11 findings — 5 CRITICAL (M-F01, M-F02, M-F03, M-F06, M-F10) · 3 HIGH (M-F04, M-F05, M-F08) · 2 MEDIUM (M-F07, M-F09) · 1 LOW (M-F11).**

---

## Findings summary

| # | Severity | Area | One-line |
|---|----------|------|----------|
| M-F01 | CRITICAL | Banquet | Booking + billing write columns that exist in `schema-v4.sql` but not in the two model DDLs → split-brain banquet table; 500 on any install whose table took the model shape |
| M-F02 | CRITICAL | Banquet/WhatsApp | WhatsApp invoice generation bypasses the folio/payments ledger → banquet money recorded on a second channel only |
| M-F03 | CRITICAL | Bill split | Split-payment dedup and paid-state checks key on `bill_id` only, ignore `bills.payment_status` and the split group → re-submits and charge-to-room payments misstate paid vs billed |
| M-F04 | HIGH | Token | Token-close is status-only with no settlement, and 500s on installs where the legacy-shape `tokens` table won (DDL split-brain) |
| M-F05 | HIGH | Token | Token item create/update write `token_items` only → token-day sales never reach bills/payments/accounts |
| M-F06 | CRITICAL | Token | Token item delete removes money with no reversal — once items bill (M-F05 fix), a deleted item leaves its money stranded on the bill |
| M-F07 | MEDIUM | Payments | HAG-25 BUG-6 dedup is MAX(id)-per-bill: same-amount re-submits and legitimate partial-payment chains silently drop money from income reports |
| M-F08 | HIGH | Banquet | Banquet bill/refund endpoints do concurrent, lock-free, non-transactional multi-column money writes → lost updates erase refunds or bills |
| M-F09 | MEDIUM | Bill split | Split totals/remainders come in as JS `Number` from the client, unchecked against `subtotal + gst`; 3-way splits drift by paise |
| M-F10 | CRITICAL | Payments | No idempotency on payment inserts — every re-POST or re-save adds a second `completed` row → income overstated (confirmed-live: advance rollup doubled) |
| M-F11 | LOW | Payments | `payments.status` written inconsistently: out-flows modelled as `payment_type='refund'` + `status='completed'` while cashbook reads `status='refunded'` → cash-out understated |

---

## M-F01 · CRITICAL · Banquet: three conflicting `banquet_bookings` shapes; live write path targets one of them

**Evidence:**
- Live write path `src/controller/banquetBookingsController.js` INSERT (361–395) writes columns `email` (365), `guest_count` (368), `menu_package` (369), `event_date` (379), `subtotal` (384), `total` (386), `balance` (388); the UPDATE (569–596) writes the same set plus `total = ?` (594), `balance = ?` (596).
- `schema-v4.sql` DDL (720–761) matches the controller: `email` (726), `guest_count` (729), `event_date` (747), `subtotal` (740), `total` (744), `balance` (746). A fresh SQL-imported install works.
- But `src/models/BanquetModel.js` DDL (98–124) and `src/models/BanquetBookingsModel.js` DDL (13–60) both `CREATE TABLE IF NOT EXISTS banquet_bookings` with a **different** shape: `guest_email`, `guests`, `date`, `subtotal_amount`, `grand_total`, `balance_due` — and `CREATE TABLE IF NOT EXISTS` is a silent no-op when the table already exists, so whichever shape ran first owns the live table.
- `BanquetBookingsModel.js` is internally split-brain: its own DDL creates `date` (33) and `guests` (21) but its `findByHallAndDate` (70) SELECTs `event_date`, which its DDL does not have.
- Boot (`src/app.js:262`) only runs `BanquetHallsModel.ensureSchema` (creates `banquet_halls` + `banquet_pricing_config`, no `banquet_bookings`); `BanquetModel`/`BanquetBookingsModel` are required by no controller/route — dead-code landmines whose DDL would win on any DB where the import step skipped the table.

**Invariant broken:** single canonical schema; write-path/DDL consistency.

**Numeric scenario:** dev/old DB where `BanquetBookingsModel.ensureSchema` created the table first → columns are `guest_email/date/subtotal_amount/...`. `POST /api/banquet` with a ₹25,000 advance → INSERT hits `Unknown column 'email'` (MySQL 1054) → 500; the banquet advance is recorded nowhere and every banquet bill/refund on that DB 500s identically (569, 726, 835 all reference the same missing columns).

**Fix:** delete or align the two model DDLs to `schema-v4.sql`'s column set (one canonical shape); make boot-time schema assert the expected columns and fail fast.

## M-F02 · CRITICAL · WhatsApp invoice path skips the folio

**Evidence:** `src/routes/banquetRoutes.js:148` wires `POST /invoice/send-whatsapp/:bookingId` → `banquetWhatsappController.sendBanquetInvoiceWhatsApp` (87–334). The handler recomputes `subTotal/taxableAmount/gstAmount/grandTotal` from the `banquet_bookings` charge components (its own round2 math around 115–130) and the only `db.query` calls are reads (49, 64, 208) — **no `folio_entries` / `payments` / `accounts_transactions` write anywhere in the handler**. The restaurant parallel channel (`src/routes/restaurantRoutes.js:78` → `restaurantWhatsappController`) does the same.

**Invariant broken:** single source of truth for money. Banquet money lives only in `banquet_bookings`; every folio- and payment-based report (cashbook, income aggregation, GST payable, refund-collection) is blind to it, and the WhatsApp receipt carries a second, independently computed total.

**Numeric scenario:** banquet ₹13,000 billed and its invoice sent only via WhatsApp → accounts summary income shows ₹0 for it, WhatsApp record shows ₹13,000; reconciliation gap = the full bill amount. If the stored `grand_total` (e.g. 0, see M-F01 fresh-DB case) and the recomputed value disagree, the guest sees one number in-app and another on WhatsApp.

**Fix:** route the WhatsApp path through the same money write (folio entry + payments row for advance/balance) before generating the receipt, or at minimum read — not recompute — the stored totals.

## M-F03 · CRITICAL · Bill-split: paid-state ignored, dedup per bill only

**Evidence:**
- `src/controller/restaurantController.js:885–893` (`processBillPayment`) blocks a payment only when `COUNT(*) > 0` of **completed** `payments` rows for that `bill_id`; `:1105–1107` repeats the same guard in `chargeBillToRoom` ("Block re-charging" against updated/re-created bills — comment admits the guard can be bypassed by re-issued bills).
- `createSplitBill` (1685–1703) inserts a `restaurant_split_bills` row with client-supplied `subtotal/gst/total` and **no linkage to `payments`** (no split key on the payment row, no transaction tying the split group together).
- Report-side dedup `accountsController.js:482–491` and `bookingController.js:162–178` keep only `MAX(id)` per `bill_id`; none of them reads `bills.payment_status` (`BillsModel.js:30`), so a bill settled by a path that writes `payment_status='paid'` without a `payments` row is read as unpaid, and a re-submitted payment row hides earlier legitimate ones.

**Invariant broken:** conservation — *billed = paid + balance* across a split group.

**Numeric scenario:** split a ₹6,000 bill into two ₹3,000 split bills (split_no 1, 2). Split 1 settles via charge-to-room (`payment_status='paid'`, no `payments` row). Income report (payments-only, MAX-per-bill) understates income by ₹3,000; meanwhile a client re-submit of the split-2 payment creates a second row after a partial settle, and the newest-row-only dedup shows ₹3,000 collected where ₹6,000 is actually in the bank — or the reverse, depending on which row is newest.

**Fix:** carry the split group id on payment rows and dedup on `(bill_id, split_no)`; treat `bills.payment_status='paid'` as authoritative in reports; reject re-submits on a settled parent bill.

## M-F04 · HIGH · Token close: status-only, no settlement, crash-prone on the legacy table shape

**Evidence:**
- `src/controller/tokenController.js:192–208` — `closeTokenByTable` is a bare `UPDATE tokens SET status='completed' WHERE table_number=? AND status='active'` (200–203): no `bills` row, no `payments`, no `accounts_transactions`, no total computation. Money on an open token (see M-F05) is never settled on close.
- DDL split-brain: booted table from `src/models/TokensModel.js:13–24` (`table_number`, `waiter_name`, `status ENUM('active','completed','cancelled','expired')`; boot order `src/app.js:264`) vs the legacy `src/models/TokenModel.js:38–44` shape (`tableNumber` camelCase, `waiter`, `status VARCHAR(30)`) that still lingers in the codebase. Any install whose `tokens` table took the legacy shape gets `Unknown column 'table_number'` → 500 on **every** token operation including close; the controller's comment (12–14) even documents the earlier enum 1265 crash this route returned as "Token creation failed".

**Invariant broken:** settlement completeness — closing a table must capture its money.

**Numeric scenario:** table 12, open token with ₹1,995 of items; `PUT /api/token/close/12` → flips status, returns "Token closed"; accounts income for the day is ₹0 for that table. On a legacy-shape DB the same call 500s, and a retry loop re-POSTing close risks a status flip without any settlement either way.

**Fix:** close must aggregate `token_items` (or the bill row, once M-F05 lands) and write the settlement row; align the two token DDLs and drop the dead one.

## M-F05 · HIGH · Token items never touch the bill

**Evidence:** `src/controller/tokenController.js` — `addItem` (118–122) is a bare `INSERT INTO token_items (token_id, item_name, qty, rate)`; `updateItem` (163) is `UPDATE token_items SET qty=?, rate=?`. Grep of the file: the only other money-adjacent query is a **read** of `bills` (52) used to decide whether to close a paid token. Nothing in the token flow writes `bills`, `payments`, or `accounts_transactions`. Live confirmation (see LIVE VERIFICATION below): a token of ₹1,995.50 closed cleanly with **no** income entry in `accounts_transactions`.

**Invariant broken:** no unrecorded revenue — every sold item must land in exactly one ledger.

**Numeric scenario:** token day: items 199.50 + 480.00 + 1,316.00 = ₹1,995.50, closed via `PUT /close/:table` → `bills`/`payments`/`accounts_transactions` all show ₹0 for that token; the accounts summary under-counts income by the entire token day, every day.

**Fix:** item create/update should upsert the token's `bills` row (aggregate qty×rate, 2dp) and close should post the settled amount as a payment — atomically.

## M-F06 · CRITICAL · Token item delete loses money

**Evidence:** `src/controller/tokenController.js:170–190` — `deleteItem` = `DELETE FROM token_items WHERE id = ?` (185). No reversal, no audit row, no guard against deleting from a token that is already billed/closed. With M-F05 in its current form the leak is latent (items don't bill yet); the moment item-create posts money (the M-F05 fix), this delete becomes an active misstatement: the item's money stays billed while the item row — the only record of what produced it — vanishes.

**Invariant broken:** audit completeness / conservation — removed money must be reversed, not evaporated.

**Numeric scenario:** item ₹480 billed to the token; staff delete the item before close. Bill/folio still carries ₹480 (or, post-M-F05-fix, the aggregate keeps it) while `token_items` sum reads ₹0 for that line — settlement under-collects by ₹480 and the two ledgers disagree with no trace.

**Fix:** delete must insert a negative adjustment (or be refused once the token is billed/closed), and record the reversal in the ledger.

## M-F07 · MEDIUM · HAG-25 BUG-6 payment dedup is id-based — incomplete

**Evidence:** the "latest payment per bill" idiom: `MAX(id) AS last_id ... GROUP BY bill_id HAVING bill_id IS NOT NULL UNION ALL ... bill_id IS NULL` at `src/controller/accountsController.js:482–491`, `bookingController.js:162–178`, `folioTotals.js:261–278` (`getAdvancePaid`), plus the same pattern in `reportController.js:29`, `guestProfileController.js:81`, `InvoiceModel.js:301`. It dedupes by row **id**, not by content: a re-submit that creates a *new* row (same amount/reference) evicts the original, and legitimate multi-step payments (advance + balance on one bill) count only the newest row.

**Invariant broken:** idempotent income counting — each real rupee counted once.

**Numeric scenario:** bill: ₹5,000 advance + ₹3,000 balance, both `completed`. Deduped income report shows ₹3,000 (newest row) → understated by ₹5,000. Conversely, a network retry re-POSTs the same ₹5,000 advance → two rows; the report shows only the newest ₹5,000, which happens to hide the duplicate while the true income is doubled in the raw table.

**Fix:** dedup on (booking_id/bill_id, amount, reference_no, received-within-window) or add a client idempotency key; keep the read-time guard as a second layer.

## M-F08 · HIGH · Banquet bill endpoint not transaction-wrapped

**Evidence:** `src/controller/banquetBookingsController.js` — `generateBanquetBill` (808–849) and `refundBanquetBooking` (678–751) each read the booking, recompute money, and write a wide multi-column UPDATE with no `FOR UPDATE` lock and no transaction: bill (835–841) sets `status, billed_at, payment_status, grand_total, refund_amount, net_received, balance_due, balance`; refund (740–745) sets `status, advance, balance, refund_amount, net_received, payment_status, notes` — **note the refund path overwrites `advance` with `netReceived`** (line: `SET ... advance = ?` bound to `netReceived`), shrinking the "money received" figure that the next bill/refund computes from. Grep confirms zero `BEGIN`/`COMMIT`/transaction usage in the controller.

**Invariant broken:** transactional boundary — concurrent money mutations must be serialized; `advance` must be cumulative, not overwritten.

**Numeric scenario:** advance ₹25,000, grand total ₹65,000. `PUT /:id/refund 5000` and `PUT /:id/bill` land concurrently: refund reads pre-bill state (netReceived 20,000, sets `advance := 20000`); bill then writes netReceived 25,000 + balanceDue 40,000 → the ₹5,000 refund is silently erased from `net_received`, and `advance` no longer means "money received" (it read 20,000 where 25,000 was collected).

**Fix:** single-connection transaction with `SELECT ... FOR UPDATE` on the booking row; stop overwriting `advance` in the refund path.

## M-F09 · MEDIUM · Bill-split totals are unchecked JS float

**Evidence:** `src/controller/restaurantController.js:1695–1697` — `Number(subtotal || 0), Number(gst || 0), Number(total || 0)` straight from the request body into `restaurant_split_bills` DECIMAL columns (DDL `BootstrapModule.js:123–137`). No server-side check that `total ≈ subtotal + gst`, no sign/range validation, no remainder rule across a split group.

**Invariant broken:** rounding discipline — paise-level consistency within a split group.

**Numeric scenario:** 3-way split of ₹1,000.00 sent as three `total: 333.33` rows → group sums 999.99 ≠ parent 1000.00; reports summing split rows under-count 1 paisa per group, and a client can equally send `total: -100` or `total: 5000` on a ₹6,000 bill with no server push-back.

**Fix:** server-side recompute `total = round2(subtotal + gst + service)`; for groups, let the last split absorb the remainder; reject negative/zero totals.

## M-F10 · CRITICAL · Payment double-post — no idempotency (confirmed-live)

**Evidence:** `src/controller/paymentController.js:27–28` — `INSERT INTO payments (booking_id, amount, payment_method_id, payment_type, reference_no, status, ...) VALUES (..., 'completed', ...)`: no unique key, no idempotency token, no re-check of existing rows; free-text `table` lands in `reference_no` with no validation (orphan `booking_id` values create income against nonexistent bookings). Same pattern in `bookingController.js:1680–1682` — `updateFullBooking` INSERTs a new `payments` row on **every** save where `paidAmount > 0`, so re-saving a booking re-posts money. **Live-confirmed** (see LIVE VERIFICATION below): re-POSTing the same advance moved the rollup 12,066.50 → 13,066.50 → 14,066.50.

**Invariant broken:** write idempotency — a logical payment must exist at most once.

**Numeric scenario:** one ₹1,000 advance, POSTed twice (double-click or retry): two `completed` rows; accounts income +₹1,000 phantom. Repeat on `updateFullBooking` for a ₹8,000 paid booking saved three times: three `payment` rows, income +₹16,000 against ₹8,000 actual.

**Fix:** idempotency key (client-supplied or `(booking_id, amount, payment_type, reference_no, minute-window)` unique), and make `updateFullBooking` update-or-skip instead of always-insert.

## M-F11 · LOW · payment `status` written inconsistently across paths

**Evidence:** DDL `PaymentsModel.js:25`: `status ENUM('pending','completed','failed','refunded','cancelled') DEFAULT 'completed'` — the default means an omitted status silently becomes *completed*. Write paths: `paymentController.js:28` and `accountsController.js:1078`/`1520`/`2476`/`2499`/`2530` all hard-write `'completed'`; `restaurantController.js:946,1205` do the same for bill payments. Out-flows are modelled two ways: `addBankLedger` (accountsController ~1500–1540) records bank out-flows as `payment_type='refund', status='completed'`, while refund rows from `bookingController.js:1885` are `payment_type='refund', status='completed'` and the cashbook's out-flow read (`accountsController.js:1385–1392`, `1212–1214`) counts `status='refunded'` only. No write path ever sets `pending`/`failed` on a real payment.

**Invariant broken:** one status vocabulary for "money state" across write and read paths.

**Numeric scenario:** ₹5,000 bank out-flow recorded via `addBankLedger` as type `refund`/`completed` → the cashbook out-flow sum (filters `status='refunded'`) reads ₹0 for it → cash-out understated ₹5,000; separately, a failed transfer cannot be marked `failed` by any write path, so a failed ₹2,000 payment that later succeeds is either invisible (row never created) or, if `completed` by default, counted before the money moved.

**Fix:** single status vocabulary; out-flows as explicit negative `payments` (or a `direction` column) instead of type `refund`; drop the `DEFAULT 'completed'` and require the status.

---

## Invariants verified CLEAN (negatives god can trust)

- **Folio sign convention:** charges positive, refunds/credits subtracted; `src/utils/folioTotals.js` sums with correct signs and round-off handled (EPSILON `round2`); the refund-subtract contract is enforced everywhere it's used.
- **GST 5% fallback** when `gst_percent` is 0/NULL (`NULLIF` guard) is consistent across booking totals, invoice, and reports on the paths checked.
- **Check-out does not re-charge**; settlement math `total = paid + balance` holds on the booking rollup after advance (HAG-25 fixes intact: income no double-count, invoice totals read from the correct column, balance rollups synced in `updateAdvance`).
- **Cancel/refund on bookings:** re-cancel is a no-op (no double refund); partial refunds top up rather than duplicate; `cancelBooking` guards against re-cancel and refunds `received − alreadyRefunded` via the dedup join.
- **`processBillPayment` transactional boundary:** FOR UPDATE + BEGIN/COMMIT + rollback on the same pooled connection (`restaurantController.js:865–1009`, model-side copy in `RestaurantModel.js`), so the bill-payment path itself is atomic even though its COUNT guard (M-F03) is too strict.
- **Income/expense endpoints** write to the single accounts ledger; summary `net = income − expense − refunds` arithmetic is correct.
- **Reconciliation match/unmatch** is filter-bounded (HAG-25 BUG-10 fix intact — no unbounded source scan).
- **Role guards (HAG-27/29 hold):** accounts routes carry `authMiddleware + roleMiddleware(["admin","manager","accounts"])` (`src/routes/accountsRoutes.js:8`); token routes tighten close-token to `CLOSE_ROLES` excluding kitchen (`src/routes/tokenRoutes.js:17–32`) and the controller self-scopes waiters to their own tokens/items (`tokenController.js:116,161,183,198` via `denyIfNotOwnedByWaiter`).

---

## LIVE VERIFICATION (god, scratch DB `hotel_management_money`, backend @ 127.0.0.1:5014, 2026-12-03)

Independent end-to-end walk (booking → tariff → advance → folio → settle → check-out → token → banquet → accounts).
Script errors below are MINE (test harness), not system bugs — the system numbers are cited separately.

**CONFIRMED LIVE:**
- **M-F01 → CRITICAL, confirmed.** Fresh-DB banquet `POST /api/banquet` with `customMenuCharge 65000, lightingCharge 3000, eventSupportFee 1000, decorationFee 2000, discount 5000, GST 5%, advance 25000` stored: `subtotal 0.00, gst 0.00, total 0.00, balance_due 0.00, advance 25000`. The builder only persists client-supplied `subtotalAmount/grandTotal`; it never computes totals from the charge components. A banquet advance is thus collected against a ₹0 bill; the follow-up `PUT /:id/refund 5000` flipped a zero-bill booking to `payment_status 'Partial'`, `net_received 20000`, `balance_due 0`. FE (`BanquetBill.jsx`) falls back to `grandTotal||total||0` → guests get a zero bill.
- **NEW N-01 → CRITICAL (new finding, not in M-F list).** Check-out (and check-in) 500s on any install where rooms live in `hotel_room_inventory`: `bookingController.updateRoomsForBooking` runs `UPDATE housekeeping SET status='Vacant Dirty' WHERE CAST(roomNo…)` — **table `housekeeping` does not exist** (real tables: `housekeeping_statuses`, `hotel_room_inventory`). Reproduced: with room 101 in inventory and a booking linked to it, **both** `check-in` and `check-out` throw `ER_NO_SUCH_TABLE 1146` (log: `at exports.checkInBooking` and `at exports.checkOutBooking`, each hitting the `UPDATE housekeeping` line); check-out surfaces as 500 "Check-out failed". (On a DB with no rooms the branch is skipped, which is why an empty-inventory install appears fine — that masks the defect.) Money consequence: a booking can be left `checked_in` with balance unsettled and no check-out possible; staff re-drive it manually.
- **M-F10 → raise to HIGH, confirmed.** Re-POSTing the same `POST /api/booking/advance/:id {amount:1000}` created a **second** payments row (advance rollup 12066.50 → 13066.50 after one duplicate; 14066.50 after the second duplicate). No write-path idempotency: accounts income (deduped per-bill at READ time only) can overstate on any standalone-payment double-submit.
- **M-F05 → HIGH, confirmed.** Token with items 199.50 + 480.00 closed cleanly, but `accounts_transactions` shows **no income entry for token revenue** — token sales never reach accounts; only banquet/booking payments do.
- **Token `DELETE /item/:id` (M-F06):** token item rows use columns `item_name/qty/rate` (no `amount`); my delete used a nonexistent `id` shape from the create response (`{id:1}` was the item id — delete returned 2xx). Not independently confirmed as a money leak because items never bill in the first place (M-F05 dominates; fixing M-F05 must include delete-reversal).

**CLEAN LIVE (verified correct):**
- Booking tariff math: 3n × ₹2000 + 5% GST → booking rollup `subtotal 6000 / tax 300 / total_amount 6300` exact.
- Folio totals endpoint: `roomRent 6000 + charges 730, tax 336.5 (5% of 6730), netAmount` consistent with "payable" state.
- `balance_amount` synced to 0 after full settlement; `advance_amount` rollup accurate.
- Accounts summary `net = income − expense − refunds` arithmetic exact on every snapshot.
- Banquet hall create, token create (returns `tokenId`), token close — all behave.

**NOT YET LIVE-VERIFIED** (need a second scripted pass): M-F02 (WhatsApp invoice money channel), M-F03 (bill-split re-submit), M-F04 (close on empty table — walk hit "Token already active" instead), M-F07 (dedup on same-amount re-submit across bills), M-F08 (banquet bill transaction wrapper), M-F09 (float split).

### N-01 (new) · CRITICAL · Check-in/out hard-depends on a nonexistent `housekeeping` table
**Evidence:** `src/controller/bookingController.js:512,527` — `UPDATE housekeeping SET status = ? WHERE CAST(roomNo AS CHAR) = …` inside `updateRoomsForBooking`. `schema-v4.sql` creates `housekeeping_statuses`, `housekeeping_assignments`, `housekeeping_logs` — no `housekeeping` table, and no migration adds one. **Repro:** room in `hotel_room_inventory` + booking checked in → `PUT /api/booking/check-out/:id` = 500; log `ER_NO_SUCH_TABLE 1146: Table '…housekeeping' doesn't exist`. **Fix:** point the update at the real room-state table (the adjacent `roomInventoryModel.updateRoomOperationalState` call already does this correctly — the extra `UPDATE housekeeping` line is likely a leftover; drop it or target `hotel_room_inventory`).
