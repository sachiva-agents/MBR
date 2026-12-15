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
  `restaurantController`, `NotificationModel`): COLLATE-only
  ` COLLATE utf8mb4_unicode_ci` appended.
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
2. **After (this commit)**: `DROP DATABASE` + re-`initialize.js` to the
   full 110-table floor → **110/110 tables `utf8mb4_unicode_ci`,
   0 general_ci** → authed `GET /api/housekeeping/checkout-report`
   **200** `[]`.
3. **Full 0-fail chain on the initialized floor** (exit 0):
   routes **515 pass / 0 fail / 14 skip** (checkout-report = PASS; the 14
   skips are the pre-existing SKIP-set) · lifecycle **120/0** ·
   write-probe **55/0** · scenarios **124/0** (S1–S12 all green — S11/S12
   income journeys re-proven on the uniform floor).
4. DDL-only scope check: `git diff` = **117 closer-line pairs in 44 `.js`
   files** (+ the regenerated `test/reports/api-routes.json` from the
   0-fail run). No query text, no API contract, no schema-v4.sql changes.

## Residual, flagged not fixed (out of form-(a) scope)

On the full **127-table** shape, app-boot additionally creates 17
schema-v4 lazy tables: **125/127 unicode_ci**, but
`hk_completed_cleaning_logs` and `night_audit_snapshots` land
`general_ci` — the clause is missing in the LAZY section of
`schema-v4.sql` itself (a tenant-schema-source defect, not model-layer
DDL; `night_audit_snapshots` even has TWO creation paths — the schema-v4
lazy one and a fixed model-layer one in `reportsSuiteRoutes.js` — and
whichever runs first wins). The card's defect class is fully closed for
model-layer DDL; the schema-v4.sql lazy-section gap is a separate fix for
god to card (add the clause to those two lazy DDLs, or make
`initialize.js`/`schema-v4.sql` the single source).

## Pitfalls worth keeping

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
- MariaDB `information_schema.TABLES` uses `TABLE_COLLATION` (not
  `COLLATION_NAME`) and `TABLE_TYPE`/`BASE TABLE` need quoting in
  `mysql2` param queries.
