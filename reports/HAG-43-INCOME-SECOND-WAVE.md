# HAG-43 — Cancelled-stays income blindness, second wave (HAG-42 follow-up)

HAG-42 (a0d4634) closed the ≤2-line user-visible income sites. This card
ships the rest of the same defect class, per the HAG-42 scope-check
carding: four sites + one deletion + a permanent S12 guard.

## The four carded sites

### 1. dashboard `getTodayRevenue` §3 banquet-today leg (dashboardController.js)

The 3 date-column detection paths × rate/no-rate = 6 SUM branches all read
`FROM banquet_bookings b` with `WHERE DATE(...) = CURDATE()` and no status
filter. Each now carries `AND LOWER(IFNULL(b.status, 'confirmed')) <> 'cancelled'`
(same predicate as every other fix — IFNULL because a bare-NULL status must
still read confirmed-active). Pure WHERE append: the SUM expressions, the
detection ladder, and every other branch are byte-identical, so tenant
reads are unchanged; only cancelled rows stop counting toward the
"Today Revenue" KPI.

### 2. `getReportData type=banquet` — the FE Banquet listing (reportsController.js)

Two fresh-install 500s lived here (the same drift class that killed
all-bills in HAG-42):
- **`DATE(b.date)`** — the listing selected the raw legacy `date` column,
  which fresh v4 doesn't ship (only `event_date`; the legacy column comes
  from `BanquetModel.ensureSchema`, which is never called). Fresh install →
  whole listing 500s with `ER_BAD_FIELD_ERROR`.
- **`b.guests`** — a *second* drift column nobody had noticed: fresh v4
  ships `guest_count`, the `guests` column is also ensureSchema-only
  (BanquetModel.js:138). The all-bills branch had already dodged both
  (it selects neither), which is why S11's fresh runs were green.

Fix — new drift helpers, reusing the controller's own idiom:
`getBanquetBookingDateColumn()` (HAG-42) is now shared with the listing,
plus a new `getBanquetGuestsColumn()` (prefer `guests` so tenant reads
stay byte-identical, fall back `guest_count`, degrade to NULL). The
date-range filter was also re-targeted from the `date` SELECT alias to
the real column — `addDateFilter("date")` would have 500'd again on a
fresh install whenever `dateFrom/dateTo` were passed.

**Status-filter decision (carded for god):** the listing STAYS a listing —
it exposes per-row status and already has an explicit `?status=` filter
param, so it keeps showing cancelled bookings (rows carry the status; the
FE can filter). The cancelled exclusion lands on the AGGREGATE surfaces
(service-wise, the §3 KPI). If god decides a Banquet report listing should
hide cancelled rows by default, that's a one-line change to this branch —
the S12.15/S12.16 asserts encode the current (kept-listing) semantics, so
the decision is one flip + two assert-inversions.

### 3. `/service-wise` generic loop (reportsSuiteRoutes.js)

The card was right that this can't be a blanket where-append: the loop
sums 5 different tables whose status semantics differ. It now carries a
per-service status-column map (5th element of each service row):

| Service | Status column | Notes |
|---|---|---|
| Hotel Rooms | `bookings.status` | the card's own row |
| Restaurant | `bills.payment_status` | bills is the dining sales table; a `payment_status = 'cancelled'` bill is not earned sales |
| Banquet | `banquet_bookings.status` | the card's own row |
| Room Service | `orders.status` | orders is the room-service order table; a cancelled order is not sales |
| Banquet Add-ons | — | no status column; addons are per-booking lines (they die with the parent booking) |

The exclusion is appended per service and only when that column actually
exists on the deployment (new drift-aware `columnExists` helper, same
information_schema idiom as `tableExists`), so a lean install that lacks
a status column still sums instead of 500ing.

**Pre-existing bug flagged, not fixed (out of this card's class):** the
Banquet row sums `banquet_bookings.total_amount` — a GHOST column. Fresh v4
ships `total`/`grand_total` (nothing ever adds `total_amount` to
banquet_bookings: the lazy migrations add `subtotal_amount`/`grand_total`,
and the INSERT writes `total`/`grand_total`). The tenant's legacy install
has the column (so it reads there), but on any fresh install that row is
silently 0 — same invisibility shape as the all-bills `b.date` 500. The
`/service-wise` hotel row has a related latent issue: it sums
`bookings.total_amount`, which is only populated by
`recomputeBookingTotals` (a recent addition, bookingController.js:211).
Both belong to a "service-wise money-column drift" card, not the
cancelled-class one — I didn't want to mix money-correctness changes into
a status-exclusion fix and blur the diff. (S12 still proves the cancelled
exclusion works on the hotel row, because the S12 fixtures price their
bookings through the room-tariff write, which does recompute.)

### 4. `src/models/ReportsModel.js` — DELETED

Confirmed a repo-wide orphan before deletion: zero references in
`src/`, `test/`, or the frontend (the only hits were my own report
markdown + `graphify-out/` cache). No glob/dynamic requires anywhere
(checked `require("./models/…")` patterns and index files). 430 lines of
dead code that carried the identical all-bills defects — deletion is the
card's recommended disposition and removes the trap for future greps.

## Permanent guard — S12 scenario journey (17 asserts)

`test/scenarios.test.js journeyIncomeSecondWave`, wired into the journeys
array after S11. S11-style cancel→disappears asserts per fixed site:

- **service-wise (S12.1–S12.7):** two priced confirmed stays (check_in =
  today, room-tariff + advance so `total_amount` is populated) →
  Hotel Rooms row total > 0 (S12.5) → cancel target → row total drops by
  the target's money, control survives (S12.7).
- **dashboard §3 (S12.8–S12.11, S12.14):** baseline `/metrics` → seed
  today's banquet (700 decoration, hall rate 0 so the delta is exact) →
  `todayRevenue` rises by **exactly 700** (S12.11 — the §3 banquet leg
  must be the branch that's live on a fresh install) → banquet cancel →
  `todayRevenue` back to baseline (S12.14).
- **banquet listing (S12.12, S12.15–S12.17):** listing 200s on a fresh
  install with the confirmed row (amount=700) — the two-column 500 is
  dead; after cancel the row STAYS listed with `status='cancelled'`
  (S12.15, the kept-listing semantics); `?status=cancelled` /
  `?status=confirmed` filters split it correctly (S12.16); and
  `dateFrom/dateTo` 200s on a fresh install (S12.17) proving the
  alias-filter re-target.

Idempotent stamp fixtures + cleanups, same as S11.

## A fifth defect found proving this (banquet listing status filter 500)

S12.16 (`?status=confirmed`/`?status=cancelled` on the banquet listing)
surfaced another latent bug: the status filter appended
`AND status = ?` — UNQUALIFIED. `banquet_bookings` and the LEFT JOINed
`banquet_halls` BOTH have a `status` column, so any status-filtered listing
read 500s on every deployment (fresh AND tenant) with an ambiguous-column
error. The filter param existed in the API but was unusable — the same
"never exercised on a screen nobody uses" shape as the others. Fixed:
`AND b.status = ?` (the alias the whole branch already qualifies on).

## Verification (initialized scratch floor, per god's 12-14 rule)

Fresh install 500-proof happens on the initialized floor: drop
`hotel_management_hag43` → `DB_NAME=hotel_management_hag43 node
initialize.js` (schema-v4.sql + bootstrap; 110 tables) → boot backend
@5059 → poll admin login 200 → full chain.

- **S12 17/17** on the initialized floor: service-wise hotel drop
  (S12.7), §3 banquet leg exactly +700 then drop-after-cancel (S12.11/
  S12.14 directional invariant), listing 200 with confirmed row
  (S12.12), cancelled row STAYS listed (S12.15 kept-listing semantics),
  `?status=` filters split correctly after the ambiguous-column fix
  (S12.16), date-range filter 200s via the real-column re-target
  (S12.17).
- **Full chain 0-fail:** routes 515 + lifecycle 120 + write-probe 55 +
  scenarios 122 (S1–S12; 107 pre-S12) — CHAIN-EXIT=0.
- **Pre-existing HAG-44 collation 500 does NOT block this chain:** the
  routes/lifecycle sweeps hit `/api/housekeeping` rooms CRUD only, not
  `/api/housekeeping/checkout-report` (god's 13:22 card) — verified by
  grep before claiming 0-fail. The initialized floor DOES carry the
  defect (18 general_ci model-layer tables + 92 unicode_ci) — that's
  HAG-44's territory, sequenced next.

**Tenant evidence (read-only probes, `hive/tmp/probe-hag43.js`):**
`resort_management1` (live tenant) carries BOTH `date`+`event_date` and
`guests`+`guest_count` → prefer-first ordering keeps tenant reads
byte-identical. A second deployment DB (`resort_management`) is
fresh-shape (only `event_date`/`guest_count`) → the pre-fix banquet
listing was 500ing on a REAL deployment DB, not just fresh installs.
Neither DB has `banquet_bookings.total_amount` → the `/service-wise`
Banquet row is silently 0 on every real DB (ghost column, flagged above).
Both have `start_time = TIME` → the §3 first detection branch
(`DATE(b.start_time)`) is dead on every known deployment (pre-existing,
flagged not fixed).

## Boundaries

## Boundaries

- Additive-only: the cancelled exclusions are pure WHERE appends on
  income aggregates; the drift fixes only change which column is read on
  fresh installs (tenant reads stay on `date`/`guests` — preferred
  first, byte-identical). No API contract break: the banquet listing
  keeps its columns, its per-row status, and its filter params; the
  service-wise rows keep their shape.
- `ReportsModel.js` deletion is the only removal — an orphan with zero
  importers (verified across the whole repo).
- 0 PDFs in the commit. Prod DBs READ-ONLY; all evidence below is from
  my own scratch DB.

## Files changed

- `Maa-Baglamkhi-Resort-Backend/src/controller/dashboardController.js`
  (getTodayRevenue §3 banquet 6-branch cancelled exclusion)
- `Maa-Baglamkhi-Resort-Backend/src/controller/reportsController.js`
  (banquet listing drift: shared date helper + new guests helper +
  alias-filter re-target)
- `Maa-Baglamkhi-Resort-Backend/src/routes/reportsSuiteRoutes.js`
  (/service-wise per-service status map + drift columnExists helper)
- `Maa-Baglamkhi-Resort-Backend/src/models/ReportsModel.js` (DELETED,
  orphan)
- `Maa-Baglamkhi-Resort-Backend/test/scenarios.test.js` (S12)
- `Maa-Baglamkhi-Resort-Backend/test/reports/api-routes.json`
  (suite-regenerated report)
- `reports/HAG-43-INCOME-SECOND-WAVE.md`
