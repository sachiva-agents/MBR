# HAG-44 — fresh-install 500: model-layer DDL lands utf8mb4_general_ci while schema-v4 lands utf8mb4_unicode_ci

God-pinned root cause, systemic form (a): normalize every model-layer
`CREATE TABLE IF NOT EXISTS` so all app DDL agrees on
`utf8mb4_unicode_ci` (matching schema-v4.sql and the live tenant).

## Root cause (as pinned)

On a properly-initialized fresh install the DB is created with the **server
default** `utf8mb4_general_ci`. schema-v4.sql declares its ~81 tables
explicitly `COLLATE=utf8mb4_unicode_ci`, but the ~34 tables created at RUN
TIME by model-layer `CREATE TABLE IF NOT EXISTS` (Housekeeping.js:
`housekeeping` + `hk_*`; Inventory*.js; `kitchen_orders`;
`night_audit_snapshots`; `room_*`; …) carried **no**
charset/collate clause → they inherit the server default. Any string
compare across the two classes — the repro is
`housekeepingController.getCheckoutReport`'s
`housekeeping h ON h.roomNo = r.room_number` (general_ci × unicode_ci) —
throws `Illegal mix of collations` → 500. The 5002 TENANT DB is uniform
unicode_ci, so it only blew up on a real fresh install — invisible to every
earlier round (their 6-table scratches never reached the JOIN).

## Fix (form (a), DDL-only, additive, no API-contract break)

One systemic pass over all of `src/`: **117 DDL closer lines across 44
files** now end in the canonical clause
`) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE utf8mb4_unicode_ci`.
Variant shapes, all mechanical transforms of the closer line only:
- bare-`)` closers (incl. the one-line
  `` `CREATE TABLE IF NOT EXISTS app_settings (\n ${colDefs}\n)` `` in
  `services/dynamicSettings.js`): full clause appended after `)`;
- `) ENGINE=InnoDB` closers (`inventoryMastersController`): full clause
  inserted before `ENGINE=InnoDB`;
- bare-`CHARSET` closers (`reportsSuiteRoutes.js` `night_audit_snapshots`,
  `restaurantController`, `NotificationModel`): these needed the
  collation clause added on top of the pre-existing `DEFAULT
  CHARSET=utf8mb4`. The first pass did that as a COLLATE-only insert
  right after `)` — which is the **broken option order** (see the
  fourth-bug section); it is corrected in this commit to the canonical
  `DEFAULT CHARSET=utf8mb4 COLLATE utf8mb4_unicode_ci` ordering.
The remaining closer lines already carried the clause and were left
byte-identical. `CREATE TABLE IF NOT EXISTS … LIKE …` mirrors and comment
copies of the phrase are not DDL blocks and are untouched.

The transform was mechanical but NOT a blind grep: it required a
string-literal-aware scanner, because (1) the phrase occurs in comments,
(2) 4 sites use `${interp}` table names, (3) table names come in FOUR
forms — escaped-backtick `` \`name\` ``/`` \`${VAR}\`` `, raw-backtick,
plain-ident, bare `${VAR}` — and (4) **three scanner bugs had to be caught
before applying** — documented here as the audit trail:
- a naive line-pairing scanner appended the clause after a multi-line
  `ENUM(…)` column's closing `)` (mid-block, invalid SQL) in
  `folioController` / `roomBlockModel` / `roomBlockController` — reverted;
- a regex-literal bug: `if (err && !/Table .* doesn't exist/i …)` in
  `RoomServiceModel.js:49` — the apostrophe inside the regex opened a
  phantom string that swallowed the next template literal, so the 4
  `room_*` blocks there scanned as code and were skipped — the scanner's
  code-state pass now tokenizes regex literals (last-token rule: a `/` is a
  regex start only after a keyword or value-expecting symbol, else
  division), which is why those 4 (plus 8 more in `inventoryController`,
  `roomBlockModel`, `dynamicSettings`) surfaced only on the correct pass;
- an escaped-backtick name-skip gap: the first stateless pass only skipped
  raw-backtick and plain-ident table names, so DDL whose name is
  `` \`${TABLE_NAME}\`` (or any `` \`…\``) was silently dropped — 5 more
  blocks (`auditLogger.js`, `AuditLogModel.js`,
  `CompletedCleaningLogModel.js`, `paymentModel.js`, one more in
  `RestaurantModel.js`) surfaced only after the name-skip handled all four
  forms.

All three failures were caught by diff-auditing every added/removed line
before applying; the final diff is exactly **117 closer-line pairs in 44
files, zero non-DDL lines touched**, all `node --check`-clean, and the
normalizer is idempotent (final re-run fixes 0).

The normalizer/audit scripts are one-shot harnesses, kept in
`hive/tmp/normalize-collate-hag44-v5.js` + the dry-run ledger — NOT
committed to the repo.

## VERIFY (god's repro, fresh scratch `hotel_management_hag44` @5060)

1. **Before (god's 13:22 card repro shape)**: `initialize.js` floor →
   110 tables: **106 unicode_ci + 4 general_ci** (room_bills,
   room_menu_items, room_orders, room_order_items — the RoomServiceModel
   blocks the regex bug had hidden from my first scanner) →
   `GET /api/housekeeping/checkout-report` **500**
   `{"error":"Illegal mix of collations (utf8mb4_general_ci,IMPLICIT) and
   (utf8mb4_unicode_ci,IMPLICIT)…"}` (also 500 on the routes sweep:
   514/1/14).
2. **After (this commit)**: `DROP DATABASE` + `initialize.js` (init floor
   **110/110 `utf8mb4_unicode_ci`, 0 general_ci**) + boot + full chain,
   which materializes the 17 route-lazy tables to the complete
   **127-table** shape → INFORMATION_SCHEMA shows **127/127 tables
   `utf8mb4_unicode_ci`, 0 general_ci, 0 other** — including
   `hk_completed_cleaning_logs` and `night_audit_snapshots` (both
   route-lazy; **neither is in schema-v4.sql** — that part of the
   earlier "residual" note below was wrong, see the fourth-bug
   correction). Authed `GET /api/housekeeping/checkout-report`
   **200** `[]`; `GET /api/reports-suite/night-audit` **200** (proves
   the fixed `night_audit_snapshots` closer).
3. **Full 0-fail chain on the initialized floor** (exit 0):
   routes **515 pass / 0 fail / 14 skip** (checkout-report = PASS; the 14
   skips are the pre-existing SKIP-set) · lifecycle **120/0** ·
   write-probe **55/0** · scenarios **182/0** (S1–S12 income/booking
   journeys re-proven on the uniform floor, **plus the new S13 uniform
   -collation close proof, 58 asserts, all green** — see below).
4. DDL-only scope check: `git diff` vs pre-card main (e139565, HEAD of
   HAG-43) = **117 closer-line pairs in 44 `.js` files** (the net diff
   already absorbs the 3 canonical-order corrections from the fourth bug
   below — the 117-pass intermediate state had 3 closers in broken order;
   the same lines are now in canonical order, so per file:
   `restaurantController.js` 2 pairs, `NotificationModel.js` 1,
   `reportsSuiteRoutes.js` 1, all closer lines) + the new S13 journey in
   `test/scenarios.test.js` + the regenerated `test/reports/api-routes.json`
   (from the 0-fail run). No query text, no API contract, no
   schema-v4.sql changes.

## S13 — the human's 6 real phones as the close-proof fixture ids

God's 06:32 standing instruction: MBR test evidence uses the human's
**6 real phone numbers** as guest/fixture identifiers, not random stamps
(all 6 verified NEW on the tenant DB by god: 0 `guest_profiles` + 0
`bookings` rows each). The new permanent journey S13 in
`test/scenarios.test.js` is the DDL-close proof that reads AND writes
land on uniform-collation tables:

For each of the 6 phones `7247242931, 9179105848, 930115005, 7049704346,
7049704345, 6265008641` — one confirmed stay + room-tariff (1000) +
advance (500), room `T<phone>`:
- **READ surfaces while confirmed** (a mixed-collation floor would 500
  any of these): browse row `/api/hotel/guests` shows `stays=1`,
  `totalSpend >= 500`; `GET /api/hotel/guest-profile?q=<num>` →
  `stats.totalRevenue >= 500`, `stats.totalStays=1`, phone key present in
  the `guest` object; all-bills income row `hotel-<bookingId>` with
  `amount > 500`.
- **WRITE + cancel**: `PUT /api/booking/cancel/<id>` = 200; the browse
  stay count drops by exactly 1; the all-bills income row is GONE
  (cancelled-rows-are-not-income, the S11/S12 invariant — reads AND
  writes both land on uniform-collation tables).
- **Tidy gate**: a final per-booking `GET /api/booking/booking/<id>`
  confirms `bookingStatus !== "confirmed"` for all 6 — no confirmed test
  stays are left behind; room deletes are best-effort (FK refusals from
  other suites' bookings are documented, not failures).

S13 ran **58/58 green** in the 0-fail chain above. The collation gate
itself is the post-boot audit, cited per god's bar: after
`drop + initialize.js + boot + full chain` (all 17 route-lazy tables
materialized), `INFORMATION_SCHEMA.TABLES` shows **127/127
`utf8mb4_unicode_ci`, 0 `utf8mb4_general_ci`, 0 other** — "110/110 at
the init floor" was the wrong check; **post-boot is the floor**.

## The fourth scanner bug: MariaDB option order resets the collation

The first pass inserted its "COLLATE-only" clause right after `)` on the
3 closers that already carried a bare `DEFAULT CHARSET=utf8mb4`
(`restaurantController.js`, `NotificationModel.js`,
`reportsSuiteRoutes.js` `night_audit_snapshots`) — i.e. the shape
`) COLLATE utf8mb4_unicode_ci ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
with the charset clause **after** the collation clause. That ordering
is actively wrong on MariaDB: a `DEFAULT CHARSET=utf8mb4` placed after
`COLLATE utf8mb4_unicode_ci` re-derives the collation from the charset
and lands `utf8mb4_general_ci`. A live `CREATE TABLE` probe per closer
shape on this server confirms it (COLLATE-before-CHARSET →
`general_ci`; canonical order → `unicode_ci`). It stayed invisible to
every earlier verify because (a) the repro path (`checkout-report`)
never joins `night_audit_snapshots`, and (b) the init-only 110-table
floor check doesn't include the 3 route-lazy tables those closers
create — and `CREATE TABLE IF NOT EXISTS` is a no-op on a table that
already exists, so only a **fresh 127-table post-boot/chain floor**
(god's "INFORMATION_SCHEMA showing a uniform collation" bar, taken to
its full lazy-table shape) exposed it. All 3 closers are corrected in
this commit to the canonical `) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
COLLATE utf8mb4_unicode_ci`; 0 broken-order closers remain in `src/`
or `schema-v4.sql`.

## No residual remains (uniform on the full 127-table shape)

On the complete post-boot + post-chain **127-table** floor, INFORMATION
SCHEMA shows **127/127 `utf8mb4_unicode_ci`, 0 general_ci, 0 other**.
The two tables that had looked like an out-of-scope "residual"
(`hk_completed_cleaning_logs`, `night_audit_snapshots`) were actually
created by model-layer DDL — `CompletedCleaningLogModel.js` and
`reportsSuiteRoutes.js` `night_audit_snapshots` — the latter via the
broken option order that the fourth bug (above) corrected. Neither is in
`schema-v4.sql`, so the whole card is closed within form (a); there is
no separate schema-v4.sql lazy-section gap to card.

## Pitfalls worth keeping

- **MariaDB table-option ORDER is not just style**: when a `DEFAULT
  CHARSET=utf8mb4` clause appears AFTER a `COLLATE utf8mb4_unicode_ci`
  clause, the charset clause resets the collation back to the charset
  default (`utf8mb4_general_ci`). The canonical closer is `)
  ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE utf8mb4_unicode_ci`
  (charset before collation) — every closer in `src/` now matches it and
  the probe confirms both shapes.
- Fresh-install-only defects need the FULL floor: `initialize.js`
  (schema-v4 → 110 tables) before running any suite — a bare app-boot
  scratch (6-table lazy shape) can never reach the JOIN that exposes this
  class.
- `initialize.js` creates the DB with the server default collation, so
  "schema-v4 applied" ≠ "uniform collation": the model-layer DDL was the
  other half of the mix, which is exactly why form (a) (fix every DDL, not
  the DB default) was the correct systemic shape.
- DDL table names in this repo come in four literal forms
  (escaped-backtick, raw-backtick, plain-ident, `${interp}`) — a
  mechanical DDL transform must enumerate all four or it silently drops
  blocks; a `/…/'…/ ` regex literal also defeats naive string scanners.
  Audit a mechanical transform by diffing every added line against the
  shapes it is allowed to touch before applying.
- **Verify against the ACTUAL live floor, not just the init'd subset**:
  the repro `checkout-report` never touches `night_audit_snapshots`, and
  the 110-table init floor doesn't include the 17 route-lazy tables, so a
  green repro + green init floor does NOT prove the lazy-table DDL is
  uniform. The `COLLATE`/`CHARSET` order bug survived both checks; only
  the full 127-table post-boot floor (all route-lazy tables materialized)
  surfaced it.
- MariaDB `information_schema.TABLES` uses `TABLE_COLLATION` (not
  `COLLATION_NAME`) and `TABLE_TYPE`/`BASE TABLE` need quoting in
  `mysql2` param queries.
