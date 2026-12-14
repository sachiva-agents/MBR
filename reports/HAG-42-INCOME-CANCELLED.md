# HAG-42 — Income / all-bills report counts CANCELLED bookings as Income (status-blind)

Proactive god audit (tenant DB, read-only SQL): `reportsController.js
getAllBillsRows` books every hotel booking with amount>0 as `type:"Income"`
with NO status filter — 17 cancelled bookings totalling 58,800.00 were
counting as income, MORE than all 7 confirmed (23,625.00). Same
"cancelled is not a stay/earnings" rule as HAG-41, one screen nobody named.

## Fix (all additive: the income arrays just lose rows that were never income;
every field the responses carry is unchanged)

**reportsController.js `getAllBillsRows` (the card's target):**
- **Hotel branch** — the `FROM bookings b` income source now carries
  `WHERE LOWER(IFNULL(b.status, 'confirmed')) <> 'cancelled'` (the exact
  HAG-41 `ACTIVE_BOOKING_SQL` pattern; IFNULL matches the app's status-guard
  idiom because a bare-NULL status must still read as confirmed-active).
- **Banquet branch** — `banquet_bookings` writes lowercase `cancelled` on
  cancel (banquetBookingsController.js:676, STATUS_MAP "cancelled"/"canceled")
  and carries hall-rate × hours + decoration-fee money, so it gets the same
  filter. `type:"Income"` rows for cancelled banquets no longer appear.
- **Accounts branch** — untouched (card: `accounts_transactions` is a manual
  ledger; a manual Income row is income). Restaurant bills have no cancel
  status (bills are recorded-on-sell; `payment_status` unpaid/paid, not
  cancelled) — untouched.

**A FOURTH defect found proving this one (fresh-install 500):**
the banquet branch hardcodes `DATE(b.date)`, but `banquet_bookings.date` does
not exist on a fresh v4 install (schema-v4.sql:721 ships `event_date`; the
legacy `date` column is only added by `BanquetModel.ensureSchema`, which is
never called — it exists on the tenant via legacy migrations). On any fresh
DB the whole `GET /api/reports/data?type=all-bills` 500s with
`ER_BAD_FIELD_ERROR` and returns ZERO rows — which is exactly how the
status-blindness stayed invisible: the tenant has both columns, the fresh DB
has neither. S11's very first run hit it: every hotel income row read
"missing" because the sibling banquet branch threw first.
Fix (the controller's own drift-detection idiom, `getBanquetHallRateColumn`
pattern): new `getBanquetBookingDateColumn()` — prefer `date` when present
(tenant reads stay byte-identical), fall back to `event_date` (fresh
installs), degrade to a NULL billDate if a schema had neither (the row still
lists; date filters simply don't match it) instead of 500ing the report.

**In-commit scope fixes (each a ≤2-line user-visible income total, same
class):**
- `dashboardController.js getTodayRevenue` §4 hotel leg — "Today Revenue" KPI:
  `FROM bookings g INNER JOIN room_tariff` with `check_in = today`, no
  cancelled exclusion. Fixed both column variants (`check_in` /
  `check_in_date`) with the same 1-line WHERE append.
- `dashboardController.js getTotalRevenueGenerated` §4 banquet leg — "Total
  Revenue Generated" KPI: all-time banquet rate×hours+decoration sum, no
  filter. Fixed both rate-column variants.
- `reportsSuiteRoutes.js /mis` — hotel + banquet revenue sums now append
  `AND LOWER(IFNULL(status,'confirmed')) <> 'cancelled'` (the guarded
  day-end/room-occupancy/sales reports already do; MIS lagged).
- `reportsSuiteRoutes.js /night-audit` — the audit-day snapshot's hotel +
  banquet income sums get the same append (it snapshots into
  night_audit_snapshots, so an unguarded first run would poison the ledger).
- `reportsSuiteRoutes.js /day-end-summary` — the banquet daily sum was the
  one status-blind source in an otherwise guarded report (the hotel sum
  right above it already carries `status <> 'cancelled'`).

**Carded for a follow-up (HAG-43, beyond the 2-line boundary):**
- `getTodayRevenue` §3 banquet-today leg: 3 date-column detection paths ×
  rate/no-rate = 6 SUM branches, all status-blind.
- `getReportData type=banquet` (the FE "Banquet" report listing): same
  `DATE(b.date)` drift — 500s on fresh installs, AND status-blind.
- `/service-wise` generic loop (5 services incl. bookings + banquet): needs
  a per-service status-column map, not a where-append.
- `src/models/ReportsModel.js`: an ORPHANED parallel copy of the all-bills
  builder (zero references anywhere in src) carrying the identical defects —
  delete or fix; dead code.

## Scope check — every `FROM bookings` / `banquet_bookings` aggregation site

| Site | Class | Disposition |
|---|---|---|
| reportsController `getAllBillsRows` hotel + banquet | income | **FIXED (in-commit)** |
| dashboardController `getTodayRevenue` §4 hotel | income KPI | **FIXED (in-commit)** |
| dashboardController `getTotalRevenueGenerated` §4 banquet | income KPI | **FIXED (in-commit)** |
| dashboardController `getMonthlyRevenueChart` (625) | income | already guarded (`NOT IN ('cancelled')`) |
| dashboardController `getTodayRevenue` §3 banquet (6 SUM branches) | income KPI | carded HAG-43 |
| reportsSuiteRoutes `/mis`, `/night-audit`, `/day-end-summary` banquet | income | **FIXED (in-commit)** |
| reportsSuiteRoutes `/service-wise` loop | income | carded HAG-43 |
| reportsSuiteRoutes `/invoice-register`, `rooms-checkin/out`, `sales-by-guest`, `due-list`, `pax`, `day-end` hotel, `room-occupancy` | income/availability | already guarded (HAG-78 lineage; verified) |
| reportsController `getReportData type=banquet` | income listing + drift | carded HAG-43 |
| banquetBookingsController overlap guard (134) + banquetHallController delete guard (182) | availability | already correctly exclude cancelled (not income — a cancelled hall booking must re-free the slot) |
| reportsController `getReportData type=room` | occupancy listing | NOT filtered by design: a stay-report listing shows every stay (its `status` filter is explicit); the card's rule targets INCOME totals |
| accountsController:832 booking-ledger rows + accounts_transactions branch | per-booking detail / manual ledger | out of class (card: accounts is a manual ledger; the row list is a detail view, not a total) |
| housekeepingController:705 checkout report | operations | already `status = 'checked_out'` only |
| diningController:376 open-reservations COUNT | availability | counts open reservations; a cancelled reservation is correctly off the count |
| bookingController 263/297/1432/2505, InvoiceController:511, whatsappInvoiceController:68, guest* : single-booking detail reads | detail views | read one booking by id; the UI shows its status; not income aggregation |
| restaurantController:1165 checkout lookup | availability | already `IN ('checked_in','confirmed','reserved')` |
| src/models/ReportsModel.js | income (dead) | carded HAG-43 (orphan — delete candidate) |

## Verification (fresh scratch `hotel_management_hag42` @5058)

**S11 journey (new, 12 asserts, stamp fixtures, idempotent):**
confirmed hotel booking (tariff 1000 + 400 advance) appears in all-bills
income (S11.3) → cancel it → the row DISAPPEARS (S11.6) while a confirmed
control created seconds earlier still shows (S11.7). Banquet: seeded hall +
confirmed booking (700 decoration) shows as income (S11.10) → banquet cancel
→ row gone (S11.11). Plus the pre-fix 500 is proven dead: both income reads
run on a fresh install with no `date` column, and `/metrics` still 200s
(S11.12) after all four income-source edits.

**Before/after probe** (`hive/tmp/probe-hag42.js`): with the chain's fixtures
in place, the pre-fix status-blind SQL (no WHERE) counts **14 hotel rows /
34,125.00** — 13 of them cancelled stays that were never earned; the live
post-fix endpoint returns **1 hotel-income row / 1,050.00** (the single live
confirmed booking; 1050 = the documented 5% GST legacy tail on a 1000
tariff) and **0 banquet rows** (the 700-decoration booking is cancelled).
The 58,800/23,625 tenant inflation is the same shape: cancelled > confirmed.

**Full chain 0-fail exit 0 on the fresh scratch:** routes 515 + lifecycle
120 + write-probe 55 + scenarios **107** (S1–S11; 95 before S11). The
routes suite's regenerated `test/reports/api-routes.json` records
`/api/reports/data` all types + `/api/reports-suite/*` 200s on fresh
installs — the fresh-install 500 class is now covered on every chain run.

## Boundaries
- Additive-only: the income arrays lose rows that were never income; no
  response field removed or re-shaped. No API-contract break. PDF frozen.
- Prod DBs READ-ONLY (the tenant 58,800/23,625 figures are god's
  read-only SQL evidence; all writes above are on the scratch DB).
- 0 PDFs in the commit.

## Files changed
- `Maa-Baglamkhi-Resort-Backend/src/controller/reportsController.js`
  (all-bills hotel + banquet cancelled filter; drift-aware banquet date column)
- `Maa-Baglamkhi-Resort-Backend/src/controller/dashboardController.js`
  (Today-Revenue §4 hotel + Total-Revenue-Generated §4 banquet)
- `Maa-Baglamkhi-Resort-Backend/src/routes/reportsSuiteRoutes.js`
  (/mis, /night-audit, /day-end-summary banquet)
- `Maa-Baglamkhi-Resort-Backend/test/scenarios.test.js` (S11)
- `Maa-Baglamkhi-Resort-Backend/test/reports/api-routes.json` (suite-regenerated report)
- `reports/HAG-42-INCOME-CANCELLED.md`
