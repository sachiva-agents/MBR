# HAG-41 — Guest Profile data defects: cancelled stays counted + name-only guests invisible

User report: "Guest profile: when opening profile, it is not showing proper
guest profiles." Follow-on to HAG-39 (browse list). God root-caused two
defects LIVE on the tenant DB (read-only probes `hive/tmp/probe-guestprofile2.js`
/ `gp41-seed.js` / `gp41-divergence.js`).

## Root cause (god, live on tenant)

**D1 — cancelled stays count as stays.** `guestProfileController.js`:
- browse (HAG-39) `COUNT(DISTINCT bg.booking_id)` had no status filter — a
  guest whose only booking is cancelled reads `stays=1, totalSpend=0`.
  Proof: 5 live "Lifecycle" guests (9774933043, 9000052907, 9000151338,
  9868328465, 9000032759) had stays_now=1 / stays_real=0; the tenant DB held
  37 cancelled vs 10 confirmed bookings.
- `loadProfileForMobile` (detail) had no filter either — booking 51
  (cancelled, guest 91888mxn4y) rendered in the Stay History with
  `totalStays=1`.

**D2 — phone-less guests invisible.** browse keyed strictly on
`guest_profiles.phone`, and detail keyed strictly on phone. Bookings 20/21/22
("HAG32 Ghost Demo") carry `booking_rooms.guest_name` but no profile phone →
absent from browse; a name search that finds them returns `mobile=null` →
detail gets ZERO stays (the `guest.mobile ? … : empty` path).

## Fix (all in `guestProfileController.js` unless noted)

**Shared predicates** (the tested logic = the shipped logic, same pattern as
the HAG-37 helper):
- `ACTIVE_BOOKING_SQL` = `LOWER(IFNULL(b.status,'confirmed')) <> 'cancelled'`
  (IFNULL pattern matching the `bookingController` status guards; cancel
  writes lowercase `cancelled`).
- `GUEST_BOOKINGS_SELECT` + `guestBookingsFor(whereSql, params)` — the
  detail's booking rows (deduped paid totals + room charges), now always
  filtered to non-cancelled; stats computed over that SAME set.
- `BOOKING_PAID_TOTAL_SQL` — the de-duplicated completed-payment total,
  reused by browse spend so browse and detail agree on money.
- `phoneSubqueryFor(alias)` / `guestPhoneIsNull(alias)` — the "no phone"
  predicate is `NULLIF(TRIM(<phone subquery>),'') IS NULL`, not bare
  `IS NULL`: `guest_profiles.phone` is `NOT NULL` with no default on this
  non-strict server, so a phone-less walk-in stores `''`.

**D1:**
- `loadProfileForMobile` → `guestBookingsFor(phone match)` + the active
  filter: detail list and stats exclude cancelled rows.
- browse phone section: `stays`/`lastStay` become conditional aggregates
  over non-cancelled bookings only; a guest whose only booking is cancelled
  keeps their row but reads `stays=0`. Spend join excludes cancelled
  bookings (distinct booking ids × paid total, multi-room-safe).

**D2:**
- browse gains a NAME-ONLY section appended after the phone rows: one row
  per distinct (case-insensitive) non-empty `booking_rooms.guest_name` across
  bookings whose coalesced phone is phone-less and non-cancelled —
  `phone: null, profileId: null`, same fan-out-safe stays/lastStay/spend
  (spend deduped per booking first: `booking_rooms` can hold several room
  rows per booking, a straight join would multiply the total).
- `loadProfileForName(name)` — detail fallback: exact TRIM-cased name match
  across phone-less active bookings.
- `coalescedPhoneForName(name)` — a search row can be phone-less because its
  booking is a cancelled walk-in rebooking that hid the guest's real phone
  behind another coalesced value; the person's active-bookings coalesced
  phone recovers their stays via the unchanged phone path.
- `search` (q) lookup order (additive; phone-first behavior untouched):
  (1) phone match — unchanged; (2) NEW: if that returned zero stays, retry
  with the coalesced active-bookings phone; (3) NEW: exact name fallback;
  all empty → the pre-fix empty response. `/guest-profile` responses keep
  every existing field.
- FE `GuestProfile.jsx`: `openBrowseGuest` seeds the existing search with
  `guest.phone || guest.name` — phone-null rows use the name (the existing
  q= path already name-matches; no new fetch surface). Stable React keys via
  `browseRowKey` (phone rows: `p:<phone>`; name-only rows:
  `n:<lowercased name>` — the old `profileId ?? phone` key would have
  collided null/null across all name-only rows).

**New defect found while proving D2 (createGuest, bookingController.js):**
a phone-only walk-in (guestName + room, no phone) failed the whole create
with `ER_BAD_NULL_ERROR` — the HAG-39 match-or-create insert passed
`mobile || null` into the `NOT NULL`-no-default `phone` column, so the
walk-in never got a booking at all, which is exactly why D2's fixtures
didn't exist on the tenant DB. Fix: insert `mobile || ""` (the phone-less
sentinel every predicate above understands). History untouched; phone
bookings are byte-unchanged (their insert value was already non-null).

## Verification (fresh scratch `hotel_management_hag41` @5057)

**Before/after probe** (`hive/tmp/probe-gp41.js`, god's
`probe-guestprofile2.js` pattern): phone guest P = 1 confirmed + 1
cancelled; walk-in W = name-only:
```
P browse:  stays=1 lastStay=<today>          (D1: was 2 pre-fix)
P detail:  stays=1 listed=1, cancelled booking ABSENT from list (D1)
W browse:  1 name-only row phone=null stays=1  (D2: was absent pre-fix)
W detail:  status=200 stays=1 listed=1 guestName="GP41 WalkIn …" (D2: was 0 pre-fix)
```

**S10 journey** (new, 14 assertions, stamp fixtures, idempotent):
S10.1–S10.4 fixtures (P1 confirmed-then-cancelled phone guest; P2 two
confirmed stays + 500 advance; W walk-in name-only, no phone);
S10.5/S10.6 walk-in appears in browse as phone=null stays≥1; S10.7 P2
stays=2; S10.8 P1 stays=1 pre-cancel; S10.9 P1 stays→0 after cancel (D1);
S10.10 detail P1 = 0 stays + empty list (D1); S10.11 browse stays ==
detail stays for P2 (2/2); S10.12 browse totalSpend == detail
totalRevenue (money agreement, god's gp41-divergence invariant); S10.13/S10.14
name search resolves the walk-in via the fallback with totalStays≥1 (D2).

**Full chain 0-fail exit 0:** routes 515 + lifecycle 120 + write-probe 55
+ scenarios 95 (S1–S10; 81 before S10). FE build clean; jest ESM mode 8/8
suites / 59 tests. Existing S9 (same-phone dedup stays=2) still passes —
browse shape extended, not broken.

## Boundaries
- Additive-only: `/guests` shape extended by phone=null rows;
  `/guest-profile` q/bookingId responses keep every existing field. No
  API-contract break, PDF frozen, prod READ-ONLY (tenant DB evidence
  only; guest 91888mxn4y leftovers touched in scratch 5057 only).

## Files changed
- `Maa-Baglamkhi-Resort-Backend/src/controller/guestProfileController.js` (D1/D2)
- `Maa-Baglamkhi-Resort-Backend/src/controller/bookingController.js` (createGuest phone `''` fix)
- `Maa-Baglamkhi-Resort-Backend/test/scenarios.test.js` (S10)
- `Maa-Baglamkhi-Resort-frontend/src/components/Hotel/GuestProfile.jsx` (name row-click + keys)
- `reports/HAG-41-GUEST-PROFILE-STATS.md`
