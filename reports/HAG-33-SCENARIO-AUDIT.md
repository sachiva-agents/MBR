# HAG-33 — Scenario Audit: Scripted User Journeys as Permanent Regression Tests

**Assignee:** hermione-mwvxv5co
**Date:** 2026-12-14
**Scratch DB:** `hotel_management_hag33` @ 127.0.0.1:5051 (fresh install, app auto-created; god's live @5015 and the port-5002 tenant backend untouched; prod DBs READ-ONLY, untouched)

## Why this card exists

Every audit through HAG-32 was endpoint-scoped ("is this call healthy?"). None was a
user scenario — "book the same room twice, then what does All Bookings show?". Every
user-reported bug of the last two rounds (HAG-31 bell/detail/payment, HAG-32 double-
booking ghost) was exactly that class. This card closes the gap **and makes it
permanent**: the journeys ship as `test/scenarios.test.js`, wired into `npm test`, so
every future push runs user-journey checks automatically.

## Deliverable 1 — the regression suite

**New file:** `Maa-Baglamkhi-Resort-Backend/test/scenarios.test.js` (standalone node
script, same conventions as the 513/120/55 suites: per-journey seed → act → assert →
cleanup, failures collected not thrown, exit code 1 on any failure). Each journey
provisions unique stamp-suffixed rooms/guests so runs are idempotent on a shared DB
(verified: run #1 and #2 on the same used DB both 0-fail).

**Suite-runner wiring** (`package.json`, additive — existing three scripts untouched):
```
"test": "npm run test:routes && npm run test:lifecycle && npm run test:writeprobe && npm run test:scenarios",
"test:scenarios": "node test/scenarios.test.js",
```
`npm test` exit 0 with all four suites green on the committed tree:
**513 + 120 + 55 + 44 (scenarios: S1=8, S2=14, S3=5, S4=9, S5=8) — 0-fail.**

## Deliverable 2 — journey table (assertion → result → evidence)

All runs below on the committed tree, fresh `hotel_management_hag33`.

### S1 — Double-booking guard (HAG-32 invariants)
| Assertion | Result | Evidence |
|---|---|---|
| pre-create availability = true | PASS | `{"available":true}` |
| first create = 200 | PASS | bookingId returned |
| post-create availability = false | PASS | conflict listed |
| **duplicate same room+dates = 409** | PASS | 409 + `{message, conflict}` shape |
| **All Bookings shows exactly ONE confirmed row** | PASS | `rows=1` |
| distinct room, same dates = 200 | PASS | |
| non-overlapping dates, same room = 200 | PASS | |

### S2 — Payment lifecycle on a 1000 booking (HAG-30/31/32 money invariants)
| Assertion | Result | Evidence |
|---|---|---|
| booking created + tariff line set | PASS | |
| total reflects the **5% legacy GST tail** (1000 bills as 1050) | PASS | `COALESCE(NULLIF(gst_percent,0),5)` — documented, out of scope |
| collect 500 + 300 → **two distinct advance rows {500, 300}** | PASS | payment-history |
| edit-save amount UNCHANGED → **0 new rows** | PASS | 2 → 2 |
| raise field 800→900 → **exactly one new 100 row** | PASS | 2 → 3, newest row 100 |
| re-save at 900 → 0 rows | PASS | 3 → 3 |
| **lowering → 0 rows AND no auto-refund** | PASS | count stable, `summary.refunded` stays 0 (accepted behavior, documented) |
| refund action → **recorded exactly once** | PASS | `summary.refunded=300`, one new row |
| **conservation: Σ(payment rows) = paid + refunded** | PASS | |
| **remaining = total − (paid − refunded)** | PASS | |

### S3 — Booking detail (HAG-31 B)
| Assertion | Result | Evidence |
|---|---|---|
| `GET /booking/booking/:id` `roomsDetail` carries **roomType + tariff + rowTotal** | PASS | e.g. `roomType "AC ROOM", tariff 2500, rowTotal > 0` |
| legacy `rooms` string still present | PASS | additive field, no contract break |

### S4 — Notification broadcast scoping (HAG-31 A)
| Assertion | Result | Evidence |
|---|---|---|
| admin 'all' broadcast **visible to waiter, reception, manager** | PASS | each role's list contains the title |
| kitchen-specific notice **does NOT leak to waiter** | PASS | waiter titles empty of it |
| kitchen notice visible to kitchen role | PASS | |
| waiter mark-read + mark-all-read **work on the broadcast** | PASS | `is_read` flipped 1 |

### S5 — Check-in/out + cancel releases the room
| Assertion | Result | Evidence |
|---|---|---|
| check-in = 200 (no 500) | PASS | |
| **check-out with open balance = 200, no 500** | PASS | settles-or-clean, no crash |
| status → `checked_out` consistent | PASS | |
| cancel accepted, status → `cancelled` | PASS | see NEW DEFECT D-33-1 below — **was 500 before the fix** |
| **after cancel, re-book same room+dates = 200** | PASS | room released by cancellation |

## Deliverable 3 — new defects the journeys surfaced

**D-33-1 (FIXED in this commit — small/additive):** `cancelBooking` 500s on a fresh
install where the `housekeeping` table was never provisioned. Root cause: the main
`housekeeping` table is **not** in `schema-v4.sql` (only the `housekeeping_*` child
tables are); it is created lazily by the `/api/housekeeping` route bootstrap. So on a
pristine DB, `cancelBooking`'s raw `UPDATE housekeeping …` (bookingController.js)
throws `ER_NO_SUCH_TABLE` **after** the status already flipped to `cancelled` and the
room was released — the user sees a 500 even though the cancel semantically succeeded.
This is exactly the "check-in/out with balance, what does the screen say" scenario
class this card targets; the 513/120/55 suites never caught it because they run
against DBs where housekeeping was already touched.
**Fix (additive):** `bookingController.cancelBooking` now probes table existence
once (`SELECT roomNo FROM housekeeping LIMIT 0`); on `ER_NO_SUCH_TABLE` the per-room
housekeeping sync is a true no-op (nothing to sync when the table doesn't exist),
any other error still surfaces exactly as before. Multi-room behavior when the table
exists is unchanged (per-room updates preserved). Verified: S5.5 cancel = 200 and
S5.7 re-book after cancel = 200 on a fresh install; the 513 housekeeping checkout-
report route and the 120/55 suites stay 0-fail (table-present path unaffected).

**No new defects beyond the additive boundary** → no HAG-34 card needed. The two
documented-tails in scope are unchanged and only documented:
- 5% GST legacy tail (`gst_percent` 0 reads back as 5 → 3000 bills as 3150, 1000 as 1050).
- Lowering the cumulative paid field records no row and performs no auto-refund
  (refunds are the separate refund action — accepted behavior).

## Boundaries held
- Additive-only: new test file + one npm script; the D-33-1 fix changes only the
  previously-crashing fresh-install path. No API-contract breaks.
- Existing suites 513 + 120 + 55 **0-fail** alongside the new suite; **no test data
  was weakened** to make anything pass (S2's own assertion set was corrected against
  the endpoints' real response fields — payment-history doesn't expose
  `payment_type`/`reference_no`, so row-set assertions use count + amount + the
  summary's `refunded` — a test-data correction, not a guard weakening).
- PDF pipeline frozen: 0 invoice/print/baseline files touched by the commit;
  `src/uploads/invoices/*.pdf` are untracked run artifacts.
- Prod DBs `resort_management` / `resort_management1` untouched; all work on
  `hotel_management_hag33`; god's live @5015 and the @5002 tenant backend untouched.

## Files touched
- `Maa-Baglamkhi-Resort-Backend/test/scenarios.test.js` (new, ~440 lines)
- `Maa-Baglamkhi-Resort-Backend/package.json` (`test` chain + `test:scenarios`)
- `Maa-Baglamkhi-Resort-Backend/src/controller/bookingController.js` (D-33-1 cancel guard)
- `reports/HAG-33-SCENARIO-AUDIT.md` (this file)
- `Maa-Baglamkhi-Resort-Backend/test/reports/api-routes.json` (tracked suite result report, regenerated by the green 513 run)
