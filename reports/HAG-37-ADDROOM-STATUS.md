# HAG-37 — Add Room section shows a confirmed-booked room as empty/Available

User report (verbatim): "there is a room but i booked the room (took 50%, so it is
confirmed) yet the room still shows empty/available in the Add Room section."

This is a **different surface** from HAG-35 BUG-O (the dashboard donut) — it is the
booking/inventory "Add Room" UI. Same root family though: a CONFIRMED booking does not
make its room read unavailable. Both surfaces now use the SAME shared "confirmed" basis.

## Root cause (god, live on main c227509)

Probe `tmp/probe-roomsec2.js` shows every open-booking room key **exists** in
`/hotel/rooms/setup` inventory with `status=available` — the data is present; the UI
just never surfaces it. Two candidate mechanisms:

- **(A)** `components/Hotel/Room.jsx` — `getRoomAvailabilityState` (~line 72) overlays
  booked rooms from `/hotel/all-bookings` into `bookedRoomNumbers`, but
  `loadActiveBookings` (~line 177) **excluded the stored/current booking** via
  `isCurrent`. So the room the user just confirmed (usually the stored `bookingId`) was
  dropped from the "booked" set and read Available on the cards, the quick-pick, and
  the available/unavailable counts.
- **(B)** `BookingFlow.jsx` `getRoomNumbersForCategory` (~3285) feeds the form room row
  (select ~5788) and the "Add Room" FeatureModal (`<Room/>`): it showed only inventory
  `rd.status || "Available"` and had **no booked-room overlay**, so a confirmed-booked
  room listed with no "Booked" marker and stayed selectable.

## The one shared basis

New dependency-free helper `frontend/src/utils/roomAvailability.js` — the single source
of truth both surfaces (and the node suite) use:

- `isConfirmedBasisStatus(status)` — a status counts when it is open **and**
  confirmed-basis: `confirmed / checked_in / reserved / booked` (NOT a bare
  pending/inquiry draft, NOT closed/cancelled/checked-out).
- `confirmedRoomStays(rows)` → `Map<room-key, stays[]>` and
  `confirmedBookedRoomKeys(rows)` → `Set<room-key>` of rooms with at least one
  confirmed-basis stay. Intentionally **not** restricted to stays spanning today — an
  Add Room surface must mark a room that has a confirmed booking for any future stay
  (unlike the dashboard donut).
- `roomBlockedForStay(roomKey, rows, newIn, newOut)` — a hard block only when a
  confirmed stay **overlaps** the form's new dates (half-open intervals). No form dates
  yet → not blocked; the room is marked "Booked" but stays selectable, and the backend
  409 duplicate guard remains the final authority.

It is ESM with zero React/axios imports so the CJS node suite can `import()` it and
assert the real basis the UI renders from — no DOM needed.

## Fix

### (A) `components/Hotel/Room.jsx`
- **Filter** (`loadActiveBookings`): removed the `isCurrent` exclusion. All open
  (non-closed) rows now feed the booked set; the shared basis decides which mark a room
  Booked. A genuine in-progress draft (inquiry/pending) still leaves the room
  selectable; a confirmed/checked-in/reserved booking — including the one this session
  just created — marks its room Booked.
- **`bookedRoomNumbers`** memo now returns `confirmedBookedRoomKeys(activeBookings)`
  (the shared basis) instead of "any open row" — so inquiry/pending no longer lock a
  room, and a just-confirmed one does.
- **Hero "Unavailable" count** (`blockedCount`) now includes the `booked` state, so a
  confirmed room is not a Booked badge on the card while the header still claims it is
  free. `getRoomAvailabilityState` already ranks booked < blocked/occupied and disables
  selection — no change needed there.

### (B) `components/Hotel/BookingFlow.jsx`
- `getRoomNumbersForCategory` now overlays the shared basis over `rd.status`:
  - rows are filtered out for the booking being **edited** (`formData.bookingId`), so
    re-saving/extending a stay on the same room is not blocked by itself.
  - a room covered by a confirmed stay gets `status = "Booked"`; it is `hardBlocked`
    (option `disabled`) only when that confirmed stay overlaps the form's new
    `checkIn/checkOut` dates. Non-overlapping confirmed stays keep the option
    selectable and labelled "Booked".
- The option renderer adds a `— confirmed booked` suffix on hard-blocked options and
  disables them; "Booked (dates free)" non-overlap rooms remain selectable. The 409
  duplicate guard on save is untouched.

Both surfaces therefore read availability from the same endpoint
(`/hotel/all-bookings`) and the same helper — ONE basis, per the card.

## Verification — before/after of the extended room-section probe

`hive/tmp/probe-roomsec2-hag37.js` (extension of god's `tmp/probe-roomsec2.js`), run
against the fresh `hotel_management_hag37` @5054:

| Step | Expected | Observed |
|---|---|---|
| Live basis BEFORE (empty fresh DB) | no booked keys | `(none)` ✅ |
| Fresh 50%-paid CONFIRMED booking for room `H37P-…` | room key enters the booked set | shared basis marks it **Booked: YES** ✅ |
| Cancel the booking (release) | key released | shared basis marks it **NO (released)** ✅ |

Pre-fix behaviour the probe documents: Room.jsx's `isCurrent` exclusion dropped the
stored booking, so that room read Available even though the confirmed-basis set now
includes it.

## Suite (all 0-fail, fresh scratch `hotel_management_hag37`)

```
513 routes (0 fail / 14 skip) + 120 lifecycle + 55 write-probe + 76 scenarios, EXIT=0
```

New **S8 journey** in `test/scenarios.test.js` (7 assertions, stamp-suffixed
fixtures, HAG-33 conventions) proves the shared basis end-to-end:
- S8.1 a confirmed 50%-paid booking for room X is created
- S8.2 the FE source `/hotel/all-bookings` carries X's confirmed row with `rooms=X`
- S8.3 the shared FE helper loads under the CJS suite (dynamic `import`)
- S8.4 room X (confirmed 50%-paid) is marked Booked by the shared basis
- S8.4b a second confirmed booking's room Y is also marked
- S8.5 cancelling Y releases room Y (basis drops it)
- S8.6 cancelling X releases room X (delta back to free)

Frontend build clean (rolldown-vite, ~2700 modules, 2.2 s).

## Boundaries honored
- **Additive only; no API-contract break** — the backend 409 duplicate guard is intact
  and untouched; this is presentation-side only.
- PDF pipeline untouched.
- Prod DBs **READ-ONLY**; own fresh scratch `hotel_management_hag37` (auto-created by
  the app; port 5054, not god's 5002/5015).
- All suites 0-fail.

## Files changed
- `Maa-Baglamkhi-Resort-frontend/src/utils/roomAvailability.js` (new shared basis)
- `Maa-Baglamkhi-Resort-frontend/src/components/Hotel/Room.jsx` (A: filter + booked set + count)
- `Maa-Baglamkhi-Resort-frontend/src/components/Hotel/BookingFlow.jsx` (B: room-row overlay)
- `Maa-Baglamkhi-Resort-Backend/test/scenarios.test.js` (S8 journey)
- `Maa-Baglamkhi-Resort-Backend/test/reports/api-routes.json` (regenerated by the suite)
- `reports/HAG-37-ADDROOM-STATUS.md`

One-off probe `hive/tmp/probe-roomsec2-hag37.js` (not committed — scratch harness).
