# HAG-32 — Double-Booking Ghost Row: Create Path Has No Room-Overlap Guard

**Assignee:** hermione-mwvxv5co
**Date:** 2026-12-14
**Scratch DB:** `hotel_management_hag32_h` @ 127.0.0.1:5002 (isolated; god's live `hotel_management_hag31` @5015 untouched; prod DBs untouched)
**Gate:** route sweep **513 pass / 0 fail / 14 skip** + lifecycle **120/0** + write-probe **55/0** — all on `hotel_management_hag32_h`, run *after* the guard landed. No test data needed fixing: no suite books the same room+dates twice (lifecycle creates omit `roomNumber`; the write-probe room is housekeeping-only; confirmed by re-running all three suites green).

---

## The fix — `createGuest` now guards room overlap before insert

**File:** `Maa-Baglamkhi-Resort-Backend/src/controller/bookingController.js` (`createGuest`, ~line 578)

**Root cause (god-live-reproduced):** the only room-overlap guards were on the *edit* paths (`updateTariff`, `updateFullBooking` → `validateRoomAvailability` → 409). The create path `POST /api/(hotel|booking)/guest` inserted a confirmed `bookings` row with **no** availability check; the FE only greys occupied rooms in the picker and never re-validates on save, so a force-save / retry / second tab / room-that-just-filled-up produced a second confirmed row for the same room+dates.

**Change (additive, +26 lines, no API-contract break):** when `body.roomNumber` + `checkIn` + `checkOut` are all present, `createGuest` now calls `validateRoomAvailability({ roomNumbers: [roomNumber], checkIn, checkOut })` (the same model the edit paths use, via `../models/hotelRoomInventoryModel`) **before any insert**. On conflict it returns the exact 409 shape `updateTariff` already returns — `message` (the same conflict wording, incl. occupant guest name) + `conflict` object — so the FE's existing conflict handling covers it without a FE change. The model and its occupancy basis (`status NOT IN 'checked_out','cancelled'`) are untouched.

## Evidence — live probes (BEFORE on god's 5015 repro, AFTER on hag32_h)

| Probe | BEFORE (god live, pre-fix) | AFTER (hag32_h, post-fix) |
|---|---|---|
| `validate-availability` before any booking, room+dates X | `available: true` | `available: true` |
| Create #1 (same room+dates+guest) | **200** (bookingId 3) | **200** |
| `validate-availability` after create | `available: false` (conflict) | `available: false` (conflict) |
| Create #2, **identical room+dates+guest** | **200 again (bookingId 4) — the ghost row** | **409** `{message: "Room … is already occupied … by …", conflict: {…}}` |
| Distinct room, same dates | — | **200** (books fine) |
| Same room, non-overlapping dates | — | **200** (books fine) |
| Edit-path tariff save on a valid booking (`POST /room-tariff/:id`) | 200 | **200 — unchanged** |

The 409 carries the same `message` + `conflict` fields `updateTariff`'s 409 carries (shape-matched by probe), so the FE already displays it.

## Payment-flow addendum (god-verified LIVE on 5015/hag31; kept green after the guard)

God re-verified the "next payment on a booking" flow against the current tree; I re-ran the same `payflow.js` probe after the commit on my scratch backend (`127.0.0.1:5002`) — **11/11 PASS**. Row sets (each collection is its own `payments` row; nothing merged or doubled):

**Booking A** (room 707-stamp, 1 night, tariff 3000) — 1500 at booking + 1000 mid-stay + 500 at completion:

```
payments:
  id 8  amount 1500.00  payment_type advance  reference_no "advance at booking"
  id 9  amount 1000.00  payment_type advance  reference_no "mid-stay collection"
  id 10 amount 500.00   payment_type advance  reference_no "final at checkout"
  → three rows {1500, 1000, 500}, sum = 3000 (completed non-refund total)
full-booking summary: paid 3000, remaining 150, total 3150  (see documented tail below)
```

**Booking B** (room 708-stamp, tariff 3000) — 1500 at booking, then edit-save raises the cumulative paid field 1500 → 2500:

```
payments:
  id 11 amount 1500.00  payment_type advance   reference_no null
  id 12 amount 1000.00  payment_type payment   reference_no "edit: collected 1000 more (amount field 1500 -> 2500) — payment on save, delta 1000 of 2500"
  → exactly one new row = the 1000 delta (HAG-31 delta logic)
full-booking summary: paid 2500, remaining 650
edit-save with the amount UNCHANGED adds 0 rows; re-saves add 0 rows.
Lowering the amount records no row and no auto-refund — refunds stay the
separate refund action (accepted behavior, documented, not changed).
```

**Documented legacy tail (out of scope — document, don't fix, per god):** the booking total math is `COALESCE(NULLIF(gst_percent, 0), 5)` (`bookingController.js:202/335/797`), so a line whose `gst_percent` is 0 reads back as **5%**: a "3000" booking totals **3150**. All the `remaining` figures above reflect that (1650/650/150 rather than 1500/500/0). Pre-existing, unrelated to the guard.

## Ghost-row cleanup for the human to review (NOT run on prod — prod DBs are READ-ONLY for agents)

Demoed on `hotel_management_hag32_h` only, with a seed that reproduces exactly what the pre-fix bug wrote: 3 confirmed bookings (KEEPER, DUP1, DUP2) for the same room+dates.

**(a) Idempotent detection query** — lists every active booking that overlaps an older active booking for the same room+dates; lowest id kept, newer ids flagged:

```sql
SELECT
  n.id  AS duplicate_booking_id,
  n.booking_code AS duplicate_code,
  o.id  AS keeper_booking_id,
  o.booking_code AS keeper_code,
  CAST(r.room_number AS CHAR) AS room_number,
  n.check_in, n.check_out
FROM bookings n
JOIN booking_rooms brn ON brn.booking_id = n.id
JOIN rooms r ON r.id = brn.room_id
JOIN booking_rooms bro ON bro.room_id = brn.room_id
JOIN bookings o ON o.id = bro.booking_id
WHERE LOWER(COALESCE(n.status, 'confirmed')) NOT IN ('checked_out','cancelled')
  AND LOWER(COALESCE(o.status, 'confirmed')) NOT IN ('checked_out','cancelled')
  AND o.id < n.id
  AND DATE(o.check_in) < DATE(n.check_out)
  AND DATE(n.check_in) < DATE(o.check_out)
GROUP BY n.id, n.booking_code, o.id, o.booking_code, r.room_number, n.check_in, n.check_out
ORDER BY n.id;
```

**(b) Commented cleanup UPDATE** — marks the newer *confirmed* duplicate cancelled with the HAG-32 tag; idempotent, financial-safe:

```sql
-- HAG-32 cleanup: cancel the newer confirmed duplicate for a room+dates overlap.
-- Idempotent (a second run touches 0 rows) and safe: it only touches
-- status='confirmed' rows and never a booking that has a completed payment.
-- The HUMAN runs this per prod DB after reviewing the detection output.
UPDATE bookings b
JOIN (
  SELECT n.id AS dup_id
  FROM bookings n
  JOIN booking_rooms brn ON brn.booking_id = n.id
  JOIN rooms r ON r.id = brn.room_id
  JOIN booking_rooms bro ON bro.room_id = brn.room_id
  JOIN bookings o ON o.id = bro.booking_id
  WHERE LOWER(COALESCE(n.status, 'confirmed')) = 'confirmed'
    AND LOWER(COALESCE(o.status, 'confirmed')) NOT IN ('checked_out','cancelled')
    AND o.id < n.id
    AND DATE(o.check_in) < DATE(n.check_out)
    AND DATE(n.check_in) < DATE(o.check_out)
  GROUP BY n.id
) dup ON dup.dup_id = b.id
SET b.status = 'cancelled',
    b.cancelled_at = NOW(),
    b.cancellation_reason = 'HAG-32 cancelled duplicate',
    b.special_requests = CONCAT(COALESCE(b.special_requests, ''), ' | HAG-32 cancelled duplicate')
WHERE b.status = 'confirmed'
  AND b.id NOT IN (
    SELECT booking_id FROM payments WHERE status = 'completed' AND booking_id IS NOT NULL
  );
```

**Before/after on the scratch DB:**

| Stage | flagged dup-pairs | distinct dup bookings | demo row statuses |
|---|---|---|---|
| BEFORE cleanup | 3 | 2 (DUP1, DUP2) | confirmed × 3 |
| AFTER cleanup #1 (affected rows = **2**) | 0 | 0 | confirmed × 1, cancelled × 2 |
| AFTER cleanup #2 (idempotency, affected = **0**) | 0 | 0 | confirmed × 1, cancelled × 2 |

Final rows: KEEPER stays `confirmed`; DUP1 + DUP2 → `cancelled` with `cancellation_reason='HAG-32 cancelled duplicate'` and the tag appended to `special_requests`. A subsequent create for the same room+dates now 409s against the keeper (guard re-check: **409**).

## Files touched
- `Maa-Baglamkhi-Resort-Backend/src/controller/bookingController.js` (+26 — the `createGuest` guard)
- `Maa-Baglamkhi-Resort-Backend/test/reports/api-routes.json` (tracked suite result report, regenerated by the 513 run)
- `reports/HAG-32-FIXES.md` (this file)
- One-off harnesses `test/hag32-probes.js`, `test/payflow-local.js`, `test/_hag32-ghost.js`, `test/_hag32-fx.js` — **not committed** (same convention as HAG-30/31), deleted after the run.

## Boundaries held
- Additive-only: new 409 response on a path that previously (incorrectly) returned 200; no API-contract break, no route signature change, model unchanged.
- Suites 513 + 120 + 55 all **0-fail** on a fresh scratch DB with the guard in place — no test data needed changing.
- PDF pipeline untouched (no invoice/print/baseline file in the commit; `src/uploads/invoices/*.pdf` are untracked test-run artifacts, not committed).
- Prod DBs `resort_management`/`resort_management1` untouched; the ghost cleanup is delivered as a reviewable query + commented UPDATE for the human. God's live @5015 backend/DB untouched.
