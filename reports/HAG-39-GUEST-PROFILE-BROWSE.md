# HAG-39 — Guest Profile: browseable guest list + per-person stay stats

User report: "hotel sidebar → in guest profile the view profile but it is not
showing proper guest profiles."

## Root cause (god, live at 2d523e0, DB hotel_management_hag32_h)

The sidebar **Guest Profile** surface (`/hotel/guest-profile`,
`components/Hotel/GuestProfile.jsx`) is **search-only**:

1. Opening the page/modal shows an empty "Enter a guest mobile no." hint —
   nothing is browsable until you know a phone or name to type.
2. No browse endpoint exists: `GET /hotel/guest-profile` requires `q` or
   `bookingId` (else 400); `/hotel/guests/search` with no `q` returns `[]`.
   The `guest_profiles` table held real profiles, but none of it was
   reachable in the UI.
3. Stay stats were per-**row**, not per-**person**: `guest_profiles` has no
   phone dedup, and every booking `INSERT`s a new profile row (same phone).
   `total_stays`/`total_spend` columns exist but are **never maintained**, so
   even the per-row numbers were stale/zero.

## Fix (additive)

**(A) New browse endpoint `GET /hotel/guests`**
(`guestProfileController.browse`, mounted in `bookingRoutes.js`):

- One row per distinct `guest_profiles.phone` (dedup), with coalesced
  name/email and the representative profile id.
- Fresh per-person stay stats computed on the fly — the stale
  `total_stays`/`total_spend` columns are deliberately NOT read:
  - `stays` = `COUNT(DISTINCT bg.booking_id)` (fan-out-safe: one person's
    bookings link to N profile rows, but the distinct booking set is the
    same no matter which row you start from).
  - `lastStay` = `MAX(b.check_out)`.
  - `totalSpend` = sum over that booking set of the **completed-payment
    total, deduped the same way `loadProfileForMobile` dedupes** (last
    completed payment per bill), so browse and the detail profile agree.
- Additive route only; `/guest-profile` and `/guests/search` are untouched.

**(B) `GuestProfile.jsx` — browse on open (no query)**

- New effect: when opened with **no** `initialBookingId`, auto-load
  `GET /hotel/guests` and render a compact table (guest, mobile, stays,
  total spent, last stay) — mobile gets one card per guest.
- Row click **reuses the existing profile render**: it seeds the search box
  with the guest's phone and runs the same `/guest-profile?q=` path, so the
  full detail view (stays, payments, documents) is the one the user already
  had.
- Empty browse list → a clear **"No guests yet"** state, not the
  mobile-only "Enter a guest mobile no." hint (which now only shows on the
  bookingId-deep-link/transient path).
- Search, bookingId deep-link, and the `documentsUpdated` reload are all
  unchanged.

**(C) `createGuest` match-or-create by phone** (`bookingController.js`)

- Before inserting a new `guest_profiles` row, look one up by phone; reuse
  it when found, insert as before otherwise. Guard: only when a phone is
  present; **history is not rewritten** — only future creates dedupe, so
  S9 (below) still sees two stays collapsed to one guest by the endpoint's
  `COUNT(DISTINCT)`, and no existing row is mutated.
- The id-proof insert now keys off the resolved `profileId` (the reuse
  branch has no `guestResult`), same value in both branches.

## Verification

**(1) Scenario regression S9** (new journey in `test/scenarios.test.js`):
two confirmed bookings for the **same phone** (distinct rooms) →
`GET /api/hotel/guests` returns exactly **ONE** guest for that phone with
**stays = 2** (S9.4/S9.5). Fresh scratch `hotel_management_hag39` @5056:
full chain 515 routes + 120 lifecycle + 55 write-probe + 81 scenarios
(S1–S9), all **0-fail**, exit 0.

**(2) UI browser smoke** (Playwright, real chromium, vite 5173 → 5056):
```
PASS  browse list renders on open (no query)
PASS  exactly ONE browse row for the shared phone (deduped)
PASS  that single row reports Stays = 2 (both bookings count)
PASS  profile pane shows stay history for that guest
PASS  row click seeded the search box with the guest's phone
PASS  search by phone renders the guest's profile
6/6 passed
```
Plus: bookingId deep-link (`/guest-profile?bookingId=<id>`) still resolves
to the full profile (stays=1 for a single-booking guest). Frontend jest
regression (ESM mode): 7/8 suites / 54 tests — the 1 red suite is the
**pre-existing** `frontend-services` stale `bookingWizardApi.js` import,
now tracked as HAG-40 (next in the queue). FE build clean.

## Boundaries

- Additive only; no API-contract break (new `GET /hotel/guests` route, no
  existing endpoint signature changed). PDF pipeline frozen. Prod DBs
  READ-ONLY; all verification on my own scratch DB (5056). All suites 0-fail.

## Files changed
- `Maa-Baglamkhi-Resort-Backend/src/controller/guestProfileController.js` (browse)
- `Maa-Baglamkhi-Resort-Backend/src/routes/bookingRoutes.js` (route)
- `Maa-Baglamkhi-Resort-Backend/src/controller/bookingController.js` (createGuest C)
- `Maa-Baglamkhi-Resort-Backend/test/scenarios.test.js` (S9 journey)
- `Maa-Baglamkhi-Resort-frontend/src/components/Hotel/GuestProfile.jsx` (browse UI)
- `reports/HAG-39-GUEST-PROFILE-BROWSE.md`
