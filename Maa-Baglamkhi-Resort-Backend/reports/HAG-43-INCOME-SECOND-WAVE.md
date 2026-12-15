# HAG-43 — income second wave: the remaining status-blind money surfaces (and the banquet listing's fresh-install 500)

Card follow-up to HAG-42 (a0d4634). HAG-42 fixed the all-bills hotel/banquet
branches + dashboard §4; this card picks up the four remaining sites god's
carding named, plus a fresh-install 500 the S12 journey surfaced while
proving them.

## Sites (all of the card's list)

1. **`/api/reports-suite/service-wise`** — a blanket where-append was NOT
   the shape: the 5 services sum 5 different tables with 5 different status
   semantics. `src/routes/reportsSuiteRoutes.js` now carries a
   per-service status-column map (bookings→`status`, bills→`payment_status`,
   banquet_bookings→`status`, orders→`status`, add-ons→none) and appends
   `LOWER(IFNULL(col,'confirmed')) <> 'cancelled'` per service — only when
   that column actually exists on this deployment (new `columnExists`
   information_schema helper, mirroring the suite's own `tableExists`
   idiom), so a lean install that lacks the column still sums instead of
   500ing.
2. **Dashboard `getTodayRevenue` §3 banquet-today leg** — 3 date-column
   paths × rate/no-rate = 6 SUM branches, all status-blind.
   `src/controller/dashboardController.js` carries the one-line cancelled
   exclusion on every branch (the HAG-41/42 shared predicate).
3. **`getReportData type=banquet` (the LISTING)** — the card's
   "filter or keep" decision: **kept as a listing** (it exposes per-row
   `status` + an explicit `?status=` filter param; the cancelled exclusion
   belongs on the aggregate surfaces, matching S11's all-bills
   cancel→row-disappears shape). Instead it carried two fresh-install 500s
   this journey killed:
   - `DATE(b.date)` / `b.guests` hardcode the legacy tenant columns; fresh
     v4 ships `event_date` / `guest_count` (`guests` exists only via the
     never-called `BanquetModel.ensureSchema`). New
     `getBanquetGuestsColumn()` (prefer `guests` → tenant reads stay
     byte-identical; fall back `guest_count`; NULL-degrade) + reuse of the
     HAG-42 `getBanquetBookingDateColumn()`; the date-range filter now runs
     on the REAL column, not the `date` SELECT alias (an alias filter 500s
     on a fresh install).
   - `AND status = ?` was unqualified — `banquet_halls` (LEFT JOINed) has
     its own `status`, so any status-filter request 500'd the whole
     listing as ambiguous. Now `b.status`.
4. **Orphaned `src/models/ReportsModel.js` (−430)** — dead parallel copy of
   the all-bills builder, zero references anywhere in `src/` or `test/`
   (grep-verified) since the controller inlined the logic. Deleted.

All additive/DDL-free; tenant reads stay byte-identical where legacy
columns exist (drift-aware prefer-tenant-column fallbacks, same idiom as
HAG-42's `getBanquetBookingDateColumn` / `getBanquetHallRateColumn`).

## VERIFY — journey guard per site (card's bar)

`test/scenarios.test.js` gains **S12** (17 asserts, stamp fixtures,
idempotent, cancel-on-cleanup), mirroring S11's cancel→drop shape:

- **service-wise (S12.1–S12.7)**: seed 2 priced confirmed bookings
  (tariff 1000 + 500 advance) → `/service-wise` 200 with the Hotel Rooms
  row, total > 0 → cancel target → hotel total **drops by ≥ 1000** while
  the control survives; Banquet row present.
- **§3 KPI (S12.8–S12.11, S12.14)**: seed a today-dated confirmed banquet
  (ratePerHour 0, 700 decoration) → `todayRevenue` rose by ≥ 700
  (floor invariant — it's a 6-leg composite KPI read off the shared
  scratch; the exact value drifts as background legs grow) → cancel the
  banquet → `todayRevenue` **strictly drops** vs pre-cancel (the §3 leg is
  the only leg the cancel can lower).
- **listing (S12.12, S12.15–S12.17)**: the banquet listing 200s on a fresh
  install with the confirmed row (amount=700); after cancel the row is
  still listed with `status='cancelled'` (kept, not dropped);
  `?status=cancelled` includes it, `?status=confirmed` excludes it;
  `dateFrom/dateTo` runs on the real `event_date` column and includes
  today's row — the alias/500 shape is dead.

## Evidence (fresh scratch `hotel_management_hag43`, initialize.js floor, @5059)

- **lifecycle 120/0 · writeprobe 55/0 · scenarios 124/0 (incl. S12 17/17)** —
  my suites are clean on the full initialized floor.
- **routes sweep 514 pass / 1 fail / 14 skip** — the single fail is
  `GET /api/housekeeping/checkout-report` 500 "Illegal mix of collations
  (utf8mb4_general_ci,IMPLICIT) and (utf8mb4_unicode_ci,IMPLICIT)": god's
  pinned root cause of **HAG-44** (model-layer `CREATE TABLE IF NOT EXISTS`
  without a collation clause inherits the server default), NOT this diff —
  no housekeeping code touched here. It's invisible on the 6-table floor
  (the table set is too small to reach the JOIN) and only surfaces on an
  initialized fresh install, which is why no earlier round caught it.
  Because `npm test` is `routes && lifecycle && writeprobe && scenarios`,
  the genuine 0-fail full chain lands when HAG-44's DDL normalization is in
  the same tree (next commit; verified separately).
- Read-only tenant probes (`hive/tmp/probe-hag43.js`):
  `resort_management1` = legacy shape (`date` + `guests` both present →
  the prefer-tenant fallbacks keep its reads byte-identical);
  `resort_management` = v4 shape (`event_date` / `guest_count` only);
  banquet rows 0 on both (nothing live to compare; the fresh-install 500
  is the repro) and `bookings`: 12 rows / 3 cancelled on
  `resort_management`.

## Pitfalls

- S12.11's first draft asserted "rose by **exactly** 700" — true on the
  quiet 6-table floor, false on the initialized floor (background income
  legs grow between the two `/metrics` calls: +1250 observed). Relaxed to
  the ≥700 floor invariant; S12.14 stays a strict drop (the cancel is the
  only lowering event).
- The `ER_ROW_IS_REFERENCED_2` DELETE-rooms cleanup noise in the boot log
  is the suite's caught cleanup (booking_rooms FK holds the room until
  the booking cancels) — pre-existing, caught, not a failure.

## Commit scope

`dashboardController.js` (+5) · `reportsController.js` (+40) ·
`reportsSuiteRoutes.js` (+38/−) · `test/scenarios.test.js` (+148, S12) ·
delete `src/models/ReportsModel.js` (−430, orphaned) · this report.
No PDFs. The regenerated `test/reports/api-routes.json` ships with the
HAG-44 commit (its 0-fail run).
