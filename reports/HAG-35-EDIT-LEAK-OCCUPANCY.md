# HAG-35 — Payment-history cross-booking display + occupancy overview showing 0 occupied

Two user-reported bugs, both root-caused live by god on hag31 @5015 (tree c227509).
Fixes are **additive, read-side**, keep every API response shape, and are verified on a
fresh app-created scratch DB `hotel_management_hag35` @5053.

---

## BUG-P — "payment history is showing all other bookings under one booking id"

**Root cause (god, confirmed):** frontend-only. The per-booking API is already scoped
correctly — `getPaymentHistory` runs `WHERE p.booking_id = ?` — but the full-page
"Payment History" view in `BookingFlow.jsx` called `fetchAllPayments()`, which fetches
`/hotel/payment-history` for the **8 NEWEST bookings and flattens them into one list**,
rendered under a bare "Payment History" heading with no booking context. So opening the
view for one booking showed every other booking's payments underneath.

### Surface audit (all per-booking panels confirmed scoped)

| Surface | File / line | Scoped by bookingId? | Action |
|---|---|---|---|
| BookingFlow modal payment panel | `BookingFlow.jsx` ~861/911 | Yes — reads the selected booking's own history | unchanged |
| BookingFlow full-page payments view | `BookingFlow.jsx` ~7100 (`view==='payments'`) | **No** — flattened 8 newest bookings | **fixed** |
| BookingHistory per-booking panel | `BookingHistory.jsx:308/417` | Yes — navigation carries bookingId in state | unchanged |
| Legacy PaymentHistory screen | `PaymentHistroy.jsx` | Yes — reads a single booking | unchanged |

### Fix (FE-only, additive)

- `BookingFlow.jsx`: new `paymentsScope` state (`"all"` | bookingId). Opening the
  status-bar "payments" step from a booking context scopes the view to THAT booking;
  from the plain list it stays the global scope. `renderPayments` now computes
  `visiblePayments` (booking-filtered when scoped) and renders:
  - **Scoped heading:** `Payment History — BK-…` + subtitle "Payment transactions for this
    booking".
  - **Global heading:** "Payment History" + subtitle "All bookings — recent payment
    transactions (latest 8 bookings)" + an explicit **All bookings** button when scoped.
  - Distinct empty states per scope.
- `Hotel.jsx` dashboard Payment History card: `subtitle` now labels it
  "All bookings — recent transactions (latest bookings only; open a booking's Payment
  History for its full timeline)" so the flattened card is explicitly global, not a
  per-booking leak.

No new endpoint was needed — the scoping is purely presentational over the already-scoped
API. (A scoped endpoint would be cleaner long-term but is out of the additive boundary.)

---

## BUG-O — "occupancy overview is not working / not connected to the APIs"

**Root cause (god, confirmed):** the dashboard's `Occupied` bucket read
`rooms.status`, which **only flips on check-in/check-out**. A freshly CONFIRMED booking —
the common case — left the room "available" in the room table, so the overview showed
`Occupied:0` with 11 confirmed bookings in the DB. `Hotel.jsx` `occupiedCount` had the
same gap, counting only bookings whose status contains "checked in".

### Fix (additive, read-side, response shapes unchanged)

New in-house basis: a room is **occupied** when it is covered by a booking with status
in `(confirmed, checked_in, reserved)` **and** whose stay spans TODAY
(`check_in <= CURDATE() < check_out` — the guest leaves on the check-out day, exclusive).

**Backend — `dashboardController.js`:**
- New `getInHouseRoomNumbers()`: one query → `DISTINCT room_number` from
  `bookings ⋈ booking_rooms ⋈ rooms` on the in-house predicates. Guarded by
  `tableExists` + try/catch (missing table → empty set, never a 500).
- New `isRoomOccupied(status, roomNumber, inHouse)`: out-of-service (Cleaning /
  Maintenance) **wins** and stays in its own bucket (rooms.status unchanged for those);
  else in-house → Occupied; else the old `classifyRoomStatus` "Occupied". Each room is
  counted **once** even when both signals fire.
- `getOccupiedRooms` + `getRoomOccupancyChart` now SELECT `room_number` alongside
  `status` and bucket through `isRoomOccupied`. The **4-bucket array shape is unchanged**;
  only the Occupied count's basis changed.

**Frontend — `Hotel.jsx` `occupiedCount`:** same in-house basis over all-bookings it
already has in hand (status ∈ checked-in/confirmed/reserved AND stay spans today), same
dedupe/cap as before. (One latent bug caught in review: `today` was declared *after* the
memo that now uses it — moved the declaration above the memo, no TDZ crash.)

**Optional "arriving today" (card 6c):** not added — it's a surface concern, not one of
the two reported defects. `checkInToday` already exists in `Hotel.jsx` and is unaffected.
Noted, not wired, to keep the change tight to the contract.

---

## Verification — before/after of the extended occupancy probe

`hive/tmp/probe-occ-hag35.js` (extension of god's `tmp/probe-occ.js`), run against the
fresh `hotel_management_hag35` @5053:

| Step | Expected | Observed |
|---|---|---|
| Baseline dashboard (2 seeded rooms) | Occupied=0 | `Occupied=0, Available=2, Cleaning=0, Maintenance=0` |
| Book room T **today..tomorrow, confirmed** | Occupied **+1** | `0 → 1` ✅ |
| Book room N **tomorrow..day-after, confirmed** | delta **stays +1** (tomorrow not in-house) | `1 → 1` ✅ |
| Per-booking payment-history (advance 250 on A) | A = 1 row of 250; B = 0 rows (no leak) | A=1 `[250.00]`, B=0 `[]` ✅ |
| Cancel booking A (release) | occupied room released | `1 → 0` ✅ |

All four BUG-O/BUG-P consequences confirmed live.

## Suite (all 0-fail, fresh scratch `hotel_management_hag35`)

```
513 routes (0 fail, 14 skip) + 120 lifecycle + 55 write-probe + 69 scenarios
```

New **S7 journey** in `test/scenarios.test.js` (stamp-suffixed fixtures, HAG-33
conventions), 8 assertions:
- S7.0 dashboard 4-bucket shape intact
- S7.1 today-spanning CONFIRMED booking created
- S7.2 today booking (in-house) moves Occupied +1
- S7.3 tomorrow-start booking created
- S7.4 tomorrow-start does **not** count as occupied (delta stays +1)
- S7.5 booking A's payment-history carries exactly its own advance row
- S7.6 booking B's payment-history has no leaked rows from A
- S7.7 cancelling the today booking releases the room (delta back to 0)

Frontend build clean (rolldown-vite, ~2700 modules, 2.3 s).

---

## Boundaries honored
- Additive only; **no API-contract break** (dashboard/charts + Hotel.jsx keep shapes; the
  4-bucket array and per-booking endpoints are byte-identical in shape).
- PDF pipeline untouched.
- Prod DBs **READ-ONLY**; own fresh scratch `hotel_management_hag35` (auto-created by the
  app; port 5053, not god's 5002/5015).
- Suites 0-fail.

## Files changed
- `Maa-Baglamkhi-Resort-Backend/src/controller/dashboardController.js` (in-house occupancy)
- `Maa-Baglamkhi-Resort-frontend/src/pages/Hotel.jsx` (occupiedCount + Payment History label)
- `Maa-Baglamkhi-Resort-frontend/src/components/Hotel/BookingFlow.jsx` (paymentsScope scoping)
- `Maa-Baglamkhi-Resort-Backend/test/scenarios.test.js` (S7 journey)
- `Maa-Baglamkhi-Resort-Backend/test/reports/api-routes.json` (regenerated by the suite)
- `reports/HAG-35-EDIT-LEAK-OCCUPANCY.md`

One-off probe `hive/tmp/probe-occ-hag35.js` (not committed — scratch harness).
