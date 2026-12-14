# HAG-38 — Occupancy calendar "View" should open that booking's details

User report: "the occupancy calendar's View button opens the complete booking
flow instead of that booking's details — in modal mode it does nothing (the
modal just closes)."

## Root cause (god, live at 2d523e0)

`OccupancyForecast.jsx` renders the occupancy calendar in two modes: the page
route `/hotel/occupancy-forecast` and the modal on the hotel dashboard
("View Occupancy" card, `Hotel.jsx:562` → `showOccupancyForecast` line 284,
render line 1006, passed `isModal` + `onClose`). The selected-date panel lists
that day's active bookings, each with a **View** button.

**Page mode:** View called
`navigate("/hotel/communication", { state: { bookingId } })` — **no**
`autoManage` flag. The only bookingId-consuming effect in `BookingFlow.jsx`
(the autoManage effect, ~line 2844) early-returns without that flag, so the
navigate landed BookingFlow on its default `view === "list"` — the complete
booking flow (All Bookings list), not that booking.

**Modal mode:** View called `onClose?.()` — the modal closed and nothing
opened at all.

## Fix (additive, FE-only, 2 files, +44/−1)

**(a) `BookingFlow.jsx` — new opt-in `autoView` effect** (inserted
immediately after the autoManage effect; autoManage left byte-for-byte
unchanged, `openDetails`/`openManage` bodies untouched):

```js
useEffect(() => {
  if (location.state?.autoView !== "details") return;
  const bookingId = location.state.bookingId || null;
  if (!bookingId) return;
  const matched = bookings.find(
    (b) =>
      String(b.bookingId) === String(bookingId) ||
      String(b.booking_code) === String(bookingId) ||
      String(b.bookingCode) === String(bookingId),
  );
  if (matched) {
    openDetails(matched);
    navigate(location.pathname, { replace: true, state: null });
  }
}, [bookings, location.state?.autoView, location.state?.bookingId]);
```

- Opt-in: fires only for `autoView: "details"` + bookingId. Every existing
  caller that navigates without the flag (autoManage, plain nav, back/forward)
  is unaffected.
- Same match rules as autoManage (bookingId / booking_code / bookingCode).
- `openDetails(matched)` = the read-only details pane: code / guest / dates /
  amounts / payments / folio (renderDetails, `view === "details"` at 7248).
- Then the URL state is cleared (`replace`, `state: null`) so a refresh or
  back-nav re-lands on the list view, not the details.

**(b) `OccupancyForecast.jsx` — View in BOTH modes** now navigates:

```js
navigate("/hotel/communication", { state: { bookingId: b.bookingId, autoView: "details" } })
```

In modal mode the route change unmounts the dashboard modal as a side effect —
that *is* the intended "open the booking" behaviour (the card's own
description: the modal just closing is what was broken).

## Verification

**(1) End-to-end browser smoke** (the card's fallback — RTL/jsdom confirmed
unavailable: jest env is `"node"`, no jsdom/@testing-library installed;
Playwright 1.63 + installed chromium headless shell make a real browser smoke
possible). Standalone script `hag38-smoke.js` (hive/tmp, one-off, not
committed) against a fresh scratch stack:

- scratch DB `hotel_management_hag38` on port **5055** (app auto-created),
  seeded via API: room `HAG38-S-574477` + confirmed booking
  `BK-20261214-361F82BE` (check-in today 2026-12-14, check-out tomorrow).
- vite dev on 5173 with `VITE_API_BASE=http://127.0.0.1:5055/api`
  process-env override (`.env` points at god's 5002 — never use that for my
  scratch).

P1 — page mode (`/hotel/occupancy-forecast`):
```
PASS  exactly one today cell (ring-blue-200)
PASS  selected-date panel lists the seeded booking (View button present)
PASS  URL is /hotel/communication
PASS  details pane: 'Booking Reference' marker visible
PASS  details pane shows that booking's code (BK-20261214-361F82BE)
PASS  NOT the All Bookings list view (pre-fix behaviour)
PASS  NOT the Manage Booking flow
```
P2 — modal mode (hotel dashboard → "View Occupancy" card → modal → View):
```
PASS  modal opened (Occupancy Forecast overlay)
PASS  modal unmounted (route change left the dashboard)
PASS  URL is /hotel/communication
PASS  details pane: 'Booking Reference' marker visible
PASS  details pane shows that booking's code
PASS  NOT the All Bookings list view (pre-fix behaviour)
PASS  NOT the Manage Booking flow
```
**14/14 passed**, seeded booking cancelled on cleanup. Pre-fix, the P1
navigate lands on `view "list"` (verified by god live); post-fix the "All
Bookings" h2 and the "Manage Booking" step indicator are both absent.

**(2) Regression grep (per the card):**
- `autoManage` callers: `src/pages/Dashboard.jsx:1305` only — unchanged.
- AllBookings row eye/row actions call `openManage` directly
  (`BookingFlow.jsx:5360`) — the full manage flow is untouched.
- `openDetails` / `openManage` bodies: unchanged.

**(3) jest baseline:** frontend jest in ESM mode
(`NODE_OPTIONS=--experimental-vm-modules npx jest`) = 7/8 suites, 54 tests
pass; the 1 failing suite is the **pre-existing** `frontend-services.test.js`
(stale dynamic import of `bookingWizardApi.js`, deleted on main by 594b66b /
HAG-122 — flagged in HAG-36, not mine). A plain `npx jest` (CJS mode) fails
all 8 suites with "Cannot use import statement outside a module" regardless
of my change — the repo's jest ESM tests need the flag; same result
pre/post. Production build clean.

## Boundaries

- FE-only, additive: one new effect + one button handler change. No API
  change, no backend change, no migration, PDF pipeline untouched.
- Prod DBs READ-ONLY; all verification on my own scratch DB (5055).

## Files changed
- `Maa-Baglamkhi-Resort-frontend/src/components/Hotel/BookingFlow.jsx` (autoView effect, +31)
- `Maa-Baglamkhi-Resort-frontend/src/components/Hotel/OccupancyForecast.jsx` (View navigate, +13/−1)
- `reports/HAG-38-OCCUPANCY-VIEW-BOOKING.md`
