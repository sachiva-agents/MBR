# HAG-31 — Three Live Bugs: Notification Bell, Booking Detail Fields, Edit Re-Records Payment

**Assignee:** hermione-mwvxv5co
**Date:** 2026-12-14
**Scratch DB:** `hotel_management_hag31_h` @ 127.0.0.1:5002 (isolated from god's live `hotel_management_hag31` @5015, which stayed up untouched)
**Gate:** route sweep **513 pass / 0 fail / 14 skip** + lifecycle **120/0** + write-probe **55/0** — all on `hotel_management_hag31_h`.

---

## BUG-A — notification bell empty for every non-admin role

**File:** `src/controller/notificationController.js`

**Root cause (god-confirmed):** admin broadcasts POST `{user_id: null, user_role: 'all'}`; the stored row (user_id NULL, user_role 'all') matched no non-admin query — the non-admin list/mark-read/mark-all-read filters were `user_id = ? OR user_role IN (ownRoles)` only, and 'all' is never in a role's own set.

**Change:** added `OR user_role = 'all'` to all three non-admin queries (listNotifications, markAsRead, markAllAsRead). Admin see-all branch unchanged. Additive: role-specific notifications still behave exactly as before; 'all' rows simply become visible+markable.

**Evidence (AFTER, hag31_h):**

| Probe | BEFORE (god live) | AFTER |
|---|---|---|
| admin POST `user_role:'all'` → waiter GET /api/notifications | row absent (bell empty) | **visible** — waiter list contains the 'all' title |
| waiter mark-read on 'all' row | could not mark (row not in filter) | **200**, is_read flipped |
| admin POST `user_role:'kitchen'` → waiter list | — | **not leaked** (waiter titles contain no kitchen-only item) |
| kitchen-only row → kitchen list | — | **visible** |

## BUG-B — booking detail shows no room number/type/amount

**File:** `src/controller/bookingController.js` (`getBookingById`)

**Root cause:** `GET /api/booking/booking/:id` returned `rooms` as a bare GROUP_CONCAT string ("201") — no type, no per-room amount. The rich lines already existed on `/full-booking/:id`.

**Change:** new helper `fetchBookingRoomsDetail(bookingId, checkIn, checkOut)` — same joins (`booking_rooms` + `rooms` + `room_categories`) and the same nights/rowTotal math the full-booking handler uses. `getBookingById` now attaches a **new** `roomsDetail` array of `{roomNumber, roomId, roomType, tariff, gstPercent, quantity, nights, rowTotal}`. The existing `rooms` string is untouched (additive; FE may keep using it). Null-booking short-circuit preserved (`res.json(null)`).

**Evidence (AFTER, hag31_h):** seeded room B083759 + 3-night booking @ ₹2000/night →
`GET /api/booking/booking/:id` returns `roomsDetail: [{roomNumber:"B083759", roomType:"AC ROOM", tariff:2000, gstPercent:5, quantity:1, nights:3, rowTotal:6300}]` (6300 = 2000×3×1.05), with the legacy `rooms: "B083759"` string still present.

## BUG-C — editing a booking re-records the payment every save

**File:** `src/controller/bookingController.js` (`updateFullBooking`)

**Root cause (god-confirmed):** FE edit-save PUTs the **cumulative** paidAmount on every save; the handler INSERTed a new completed payments row whenever `paidAmount > 0`. The M-F10 5-minute identical-amount dedup only caught re-submits near-simultaneous — every later edit re-recorded the whole sum.

**Change:** the explicit `idempotencyKey` path is unchanged (M-F10 intact). Without a key, the handler now computes `alreadyRecorded` = SUM of this booking's non-refund completed payment amounts, deduped on the **same basis the summary reports paidAmount on** (the `paymentsJoin` MAX(id)-per-bill idiom, scoped to `booking_id`), and INSERTs only the positive delta: `newPaid − alreadyRecorded`. The row's reference carries the context: `payment on save, delta X of Y` (prefixed with the client's remark when present). `delta <= 0` (unchanged or decreased) → **no INSERT**.

**Evidence (AFTER, hag31_h, payment-history row counts on a fresh booking):**

| Step | Count |
|---|---|
| before any save | 0 |
| save #1 paidAmount 1200 | **1** (row 1200) |
| save #2 spaced, paidAmount 1200 (user's exact complaint scenario) | **1** — zero new rows |
| save #3 paidAmount 1800 (truly increased) | **2** — exactly +1 delta row (600) |
| NEW advance POST 500 | **3** — a genuinely new advance still records once |
| duplicate advance POST 500 | **3** — M-F30 dedup still no-ops |

Suite write-probes confirm a new advance is recorded exactly once (write-probe 55/0).

---

## Files touched
- `Maa-Baglamkhi-Resort-Backend/src/controller/notificationController.js` (BUG-A, 3 queries)
- `Maa-Baglamkhi-Resort-Backend/src/controller/bookingController.js` (BUG-B helper + roomsDetail; BUG-C delta insert)
- `reports/HAG-31-FIXES.md` (this file)
- Probe harness `test/hag31-probes.js` (kept out of the commit — one-off harness, same convention as HAG-30)

## Boundaries held
- Additive-only: no API-contract breaks, no route signature changes (new response field `roomsDetail`; new 4xx/5xx not introduced).
- PDF pipeline untouched (no invoice/print file modifications; generated PDFs in `src/uploads/invoices/` are test-run artifacts, not committed).
- Prod DBs `resort_management`/`resort_management1` untouched; god's live `hotel_management_hag31` @5015 left up; all testing on `hotel_management_hag31_h`.
- HAG-25/26/27/28/29/30 intact: M-F10 idempotency-key path preserved verbatim; M-F07 read-time dedup basis reused for the delta; 0-fail across all three suites.
