# HAG-45 — Booking edit round-trip: 8 fields that silently dropped on re-save

## Status: DONE (worker-hag45-47, 2026-12-16)

The booking **edit** form (`PUT /api/hotel/full-booking/:id`) broke the round-trip
contract: a field the form can display must survive
`getFullBooking → prefill → submit → updateFullBooking → getFullBooking`. Eight
distinct seams leaked, so a re-opened edit screen dropped or reset data the guest
or staff had just entered. All eight are fixed in the backend reader + writer and
the FE edit payload/prefill, with a new S6b journey pinning each one and a
DB-level before/after proof.

## Contract

> Every field the FE edit form can show **must round-trip**: `getFullBooking`
> returns it → FE prefill → FE submit → `updateFullBooking` persists it →
> `getFullBooking` returns it. A blank value in the form must *clear* a stored
> value (not leave the stale value); an omitted value must *preserve* the stored
> value.

## The 8 bugs (before → after)

| # | Field / behaviour | BEFORE (pristine main @7f4c473) | AFTER (this work) |
|---|-------------------|----------------------------------|-------------------|
| **B1** | Unpaid `remaining` balance | Computed off `total - paid` only; a `₹200` discount + a 3rd room left `remaining` stale at `3200` even though the bill moved to `5250`. | `payableTotal = max(total - discount, 0)`; `remaining = max(payableTotal - netPaid, 0)`. |
| **B2** | Per-room pax on a pax-omitted PUT | Every room line was force-reset to `1A + 0C` (the stored `3A+1C` vanished). | Adults/children are preserved from stored `booking_rooms` when the payload omits them; an explicit value is honored; a *new* room line defaults to 0. |
| **B3** | An *added* room in the edit | The 3rd room (C) in the submit was silently dropped — the writer only `UPDATE`d existing lines. | The room-sync loop now `INSERT`s a `booking_rooms` row for a room not yet on the booking (rate, nights, total, category, pax, gst, notes). |
| **B4** | `guestCapacity` on re-open | Returned as the **display string** `"5 (4 Adults + 1 Children)"`, so the form re-opened blank/wrong. | Reader returns a numeric `guestCapacity` (pax sum) **and** a separate `guestCapacityDisplay`; the form coerces the number back to its text field. |
| **B5** | `guest_email` / `address` round-trip | The edit PUT didn't carry them, so they were lost on save. | FE edit payload sends `guest_email`/`address`; writer persists them. |
| **B5b** | Blanking email/address | Old `COALESCE` semantics meant a blank PUT could **never clear** a stored value (`address` stayed `"45 Proof Street, Bhopal"`). | Present-but-blank writes `""` (clears); an *omitted* field writes `null` (COALESCE keeps the stored value). |
| **B6** | `company_name` + GST | The new-booking path parked the name on `booking_sources` and dropped the GST entirely → re-opened blank (`null/null`). | Added `guest_profiles.company_name` + `company_gst` columns (schema-v4 + `ensureColumnSafe`); reader returns them; writer upserts them on the primary guest profile. |
| **B7** | `bookings` pax rollup | `bookings.adults/children/total_guests` drifted from the real room-line sum (showed `adults=5` when lines said 4). | `syncBookingPaxRollup` re-derives the rollup from `booking_rooms` (correlated subquery with `IFNULL` so zero-room-line cases don't 1093); `total_rooms` is `GREATEST`. |
| **B8** | Discount on the balance | A submitted `discountAmount` was not persisted (`db discount=0.00`). | `updateFullBooking` writes `bookings.discount_amount` when present; the balance/refund/advance rollups all net `IFNULL(discount_amount,0)` (identical to old when 0). |

## DB-level before/after proof

Clean-room scratch DBs, INIT on a truly empty DB (`node initialize.js`), muted boot
(`WHATSAPP_OUTBOUND_DISABLED=1`). Same `proof45.js` journey run against both:
create a 5-guest / 2-room confirmed booking + `₹1000` advance, re-PUT the whole room
list **without** per-room pax (the legacy FE shape), then re-PUT carrying per-room pax
plus an added 3rd room + a `₹200` discount.

**BEFORE** — pristine main @7f4c473, `hotel_management_hag45before` @5066 → **3/10 PASS**
```
FAIL B2 pax not reset (pax-omitted PUT)  roomA adults=1 children=0 (old code: 1/0)
FAIL B1 remaining  total=4200 remaining=3200 (stale, discount=0)
FAIL B3 added room saved  room lines = 2 (expected 3)
FAIL B4 capacity numeric  guestCapacity="5 (4 Adults + 1 Children)" (display string)
PASS B5 email/address
FAIL B6 company/GST  company_name=null company_gst=null
PASS B7 pax aggregate (rollup happened to equal the line sum on this shape)
FAIL B8 discount applied  db discount=0.00 total=4200.00 balance=3200.00
FAIL B5b blank clears  address stayed "45 Proof Street, Bhopal" (old COALESCE)

BEFORE booking_rooms (2 lines):
  H45Pv5d1s-A  rate=1000.00 total=2000.00 A=3 C=1 gst=5.00
  H45Pv5d1s-B  rate=1000.00 total=2000.00 A=1 C=0 gst=5.00   ← C room missing
```

**AFTER** — this work, `hotel_management_hag45` @5063 → **10/10 PASS**
```
PASS B2 pax not reset  roomA adults=3 children=1
PASS B1 remaining  total=5250 remaining=4050 (discount=200)
PASS B3 added room saved  room lines = 3
PASS B4 capacity numeric  guestCapacity=5 display="5 (4 Adults + 1 Children)"
PASS B5 email/address
PASS B6 company/GST  company_name="Acme Corp" company_gst="29AAAAA0000A1Z5"
PASS B7 pax aggregate  rollup adults=4 children=1 total_guests=5 total_rooms=3; line sum=5
PASS B8 discount applied  db discount=200.00 total=5250.00 balance=4050.00
PASS B5b blank clears  email="" address=""

AFTER booking_rooms (3 lines):
  H45Pv4fuj-A  rate=1000.00 total=2000.00 A=3 C=1 gst=5.00
  H45Pv4fuj-B  rate=1000.00 total=2000.00 A=1 C=0 gst=5.00
  H45Pv4fuj-C  rate=500.00  total=1000.00 A=0 C=0 gst=5.00   ← added room now persists
```

## What changed (files)

- `schema-v4.sql` — added `guest_profiles.company_name` + `company_gst`.
- `src/models/BootstrapModule.js` — `ensureColumnSafe` for the two new columns on
  pre-existing installs (same pattern as `owner_name`); a fresh install gets them
  from schema-v4.sql.
- `src/controller/bookingController.js` — reader (`getFullBooking`) returns
  `guestCapacity` (number) + `guestCapacityDisplay`, `remainingAmount`,
  `discountAmount`, `company_name`, `company_gst`; new `syncBookingPaxRollup`;
  `recomputeBookingTotals` nets the discount and re-syncs the rollup. Writer
  (`updateFullBooking`) — B2/B3 room-sync loop (preserve / insert / explicit),
  B5/B5b clear-semantics for email/address, B6 company upsert, B8 discount persist.
  `refundBooking` + `updateAdvance` rollups net the discount.
- `test/scenarios.test.js` — new `journeyBookingEditRoundTrip()` (suite label
  **S6b**, named to avoid 47's S14/S15), 13 assertions covering every bug.
- `test/reports/api-routes.json` — regenerated on the clean floor (value-drift
  only: dates 12-15→12-16, booking codes, room names — no H45P/fixture residue,
  `grep -c H45P` = 0). Precedent: c4e1a64 "value-drift only".
- `Maa-Baglamkhi-Resort-frontend/src/components/Hotel/BookingFlow.jsx` — new-booking
  create records `pax` (B7); edit PUT sends `guest_email`, `address`,
  `company_gst`, per-room `adults`/`children`, `discountAmount` (B1/B2/B3/B5/B6/B8);
  `openEditBooking` prefills `guestCapacity` as a number with a room-line fallback and
  per-room pax (B2/B3/B4).

## Gate

- **Own scratch DBs, INIT on a truly empty DB** — `hotel_management_hag45` (after)
  and `hotel_management_hag45before` (before), both dropped+recreated then
  `node initialize.js`. ✔
- **Muted boot on my own port** — `start-test.sh` (`WHATSAPP_OUTBOUND_DISABLED=1`),
  ports 5063/5066 (not the shared 5002 tenant). ✔
- **User fixture phones only** — proof uses a *phone-less walk-in* on purpose: the
  6 fixture phones are S13's pinned ids with exact per-phone stay/spend asserts, and
  any booking under them would pollute S13. A phone-less walk-in sends no WhatsApp
  and still exercises every round-trip seam. ✔
- **Additive-only, no API-contract break** — new columns via `ensureColumnSafe`
  (no-op on prod), new reader fields are purely additive; no existing signature
  changed. ✔
- **Full chain 0-fail on the clean floor** — routes 515/0 · lifecycle 120/0 ·
  write-probe 55/0 · scenarios **195/0** (incl. S6b + S13). FE build exit 0; jest
  8/8 suites 59/0. ✔
- **0 pdf/baseline/print files in commit scope** — `git status --short` shows only
  the 6 source/test files + this report; `tmp-hag45/` (proof script + logs) is
  untracked and excluded. ✔
- **Prod READ-ONLY** — all writes went to the two `hag45*` scratch DBs;
  `resort_management`/`resort_management1` untouched. ✔
