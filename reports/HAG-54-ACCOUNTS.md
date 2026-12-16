# HAG-54 — Accounts cluster: the 9 user-found defects (before/after, the user's numbers)

All proofs below ran on the owned scratch floor `hotel_management_hag54`
(clean-room init via `node initialize.js` on a truly empty DB, muted boot
`WHATSAPP_OUTBOUND_DISABLED=1`, own port 5094, `NODE_ENV=test`
`DB_NAME_TEST=hotel_management_hag54` `JWT_SECRET` set). Acceptance
probes: `hag54/probe-acceptance.cjs` (D2–D9 deltas — the shared floor
carries other suites' money, so assertions are on deltas, never absolutes)
and `test/accounts-ledger-loss.cjs` (D1, committed; runs against a
flag-booted backend). Full chain at the fixed tree: routes 515/0,
lifecycle 120/0, write-probe 55/0, scenarios S1–S13 + S18 = 199/0.

## The 9 rows (user's repro numbers)

| # | Defect (user's repro) | Before | After | Proof |
|---|---|---|---|---|
| 1 | **FAILED TRANSACTION EDIT DELETES LEDGER** (highest priority) — edit a txn, DB error mid-edit | `transaction_entries`: **2 BEFORE, 0 AFTER** (delete-then-reinsert with no transaction; the legs were gone and the header still pointed at nothing) | Forced failure after the delete → 500, **2 AFTER — legs intact, header untouched** (ROLLBACK restores everything atomically) | `test/accounts-ledger-loss.cjs` with `ACCOUNTS_UPDATE_INJECT_FAILURE_AFTER_DELETE=1`: txn id=16, `debit 500 Bank Account / credit 500 Room Revenue` before AND after the 500; header description unchanged |
| 2 | **Dashboard vs page income mismatch** — two surfaces, two bases | Page summed `records` only (manual ledger); dashboard summed `payments` only (operational) → they could never agree | Both surfaces read the SAME canonical basis: `getSummary`'s `getCanonicalIncomeBasis` — ledger revenue/expense windowed on `t.transaction_date` **plus** operational `payments` (completed, non-refund), with refunds netted. FE: `Accounts.jsx` KPI cards switched from `computedTotals` (records-derived) to `totals` (summary-derived); `GET /accounts/dashboard` already routes to the same handler | probe: `GET /api/accounts/dashboard` numbers == `GET /api/accounts/summary` numbers, same request (D3 check) |
| 3 | **Manual income excluded from dashboard** — 500 manual income + 100 expense | page income 500 / dashboard income **0** / net **−100** | both surfaces: income **500**, expense **100**, net **400** | probe deltas on the user's exact numbers: summary income delta = 500, expense delta = 100, net delta = 400 (S18.2/S18.3) |
| 4 | **Multi-payment undercount** — 600 + 400 against one bill | income showed **400** (per-bill `MAX(id)` dedup kept one leg — the M-F03 class; booking-side dedup is intentional, accounts side must sum) | income **1000**, missing 0 | probe: bill 1000 + settlements 600 + 400 → income delta **1000** (S18.6); the deduped-latest basis was replaced with `SUM(p.amount)` over all completed non-refund `payments` |
| 5 | **Date filters ignore payments/refunds/GST** — window only reached `t.transaction_date` | `from/to` filtered the ledger only; operational income, refunds and GST leaked through unfiltered | window now applied to every channel: ledger on `t.transaction_date`, payments/refunds on `DATE(p.created_at)`, GST on `i.invoice_date` | probe: a far-future window (2099) is all-zero on every channel incl. `gstPayable` (S18.9); a today-window includes the 500+1000 payments and the 200 refund (S18.10); a 2098 gap window excludes my today rows |
| 6 | **Refunds not netted** — shown separately without reducing net | `net = income − expense`, refunds only displayed | `net = grossIncome − refunds − expense`; response carries **both** additively (`grossIncome` and `net`) plus `refundTotal`, `manualIncome`, `operationalIncome` — old keys unchanged | probe: a 200 refund → `refunds` delta = 200, `net` delta = **−200** (S18.8) |
| 7 | **UPI/Card/Cheque reopen as Bank Transfer** — display mode derived from asset code (1000→Cash, 1010→Bank) | every non-cash row re-opened as "Bank Transfer" on read | the ORIGINAL method is persisted: new nullable `transactions.payment_mode` (both migration points: `ACCOUNTS_MIGRATIONS` request-time + `ensureMigratedColumns` boot-time); `recordLedgerTransaction`/`updateTransaction` write it; reads prefer it and fall back to the old asset-code derivation so **legacy rows (NULL) render exactly as today** | probe: UPI income create → edit (re-post) → re-read still **UPI**; Cash stays Cash; a row forced to `payment_mode=NULL` still derives "Bank Transfer" as before (S18.11/S18.12) |
| 8 | **Petty-cash write ops unsupported** — 501 stubs | `addPettyCash`/`updatePettyCash`/`deletePettyCash` = `pettyCashWriteUnsupported` 501s while the list endpoint read a writable `petty_cash_entries` table | implemented against the real table (CREATE TABLE IF NOT EXISTS with the canonical closer, in case a floor predates it): POST 201 + insertId, PUT COALESCE field updates, DELETE; derived `payments` view rows stay in the list but are namespaced `pay-<id>` and guarded numeric-only for update/delete (404 "Only explicit petty-cash entries…") | probe: add → update(In/750) → list round-trips → delete removes it (S18.13/S18.14); write-probe suite green |
| 9 | **GST return write ops unsupported** — 501 stubs | `addGstReturn`/`updateGstReturn`/`deleteGstReturn` = `gstReturnWriteUnsupported` 501s | implemented against `gst_return_records`: POST computes `net_payable = gstCollected − gstPaid` (or an explicit value), PUT recomputes when collected/paid change without an explicit netPayable, DELETE; derived invoice-month rows keep their period-key ids, explicit rows use numeric ids with the same guard as D8 | probe: add (collected 180, paid 30) → lists with `net_payable 150` → update to Filed/paid 180 → `net_payable` recomputed **0** → delete removes it (S18.15–17) |

## Files touched (the commit scope)

- `Maa-Baglamkhi-Resort-Backend/src/controller/accountsController.js` — D1
  transactional `updateTransaction` (START TRANSACTION / FOR UPDATE guard /
  ROLLBACK on any failure / conn.release in finally) + env-gated fault
  hook; `getCanonicalIncomeBasis` (D2/3/4/5/6) feeding both `getSummary`
  and the dashboard route; `payment_mode` persistence (D7); petty-cash +
  GST write ops (D8/9). All response additions are additive — no
  existing key changed meaning.
- `Maa-Baglamkhi-Resort-Backend/src/routes/accountsRoutes.js` — one
  migration line: `transactions.payment_mode VARCHAR(30) NULL`.
- `Maa-Baglamkhi-Resort-Backend/src/models/BootstrapModule.js` — one
  boot-time column: `ensureColumnSafe("transactions", "payment_mode", …)`.
- `Maa-Baglamkhi-Resort-frontend/src/pages/Accounts.jsx` — KPI cards now
  read the summary-derived `totals` (retired the records-only
  `computedTotals`). Petty-cash/GST forms were already wired to the
  endpoints (they 501'd against the stubs) — no FE wiring needed.
- `Maa-Baglamkhi-Resort-Backend/test/scenarios.test.js` — new S18 journey
  (17 checks).
- `Maa-Baglamkhi-Resort-Backend/test/accounts-ledger-loss.cjs` — the D1
  forced-failure repro (committed; needs a flag-booted backend).

0 pdf / 0 baseline / 0 print files in the commit (the
`test/reports/api-routes.json` line-ending churn from earlier boots was
deliberately left OUT of the commit; it is not part of this work).

## Known pre-existing flake (not introduced here)

S12.11 (dashboard banquet leg rose by exactly 700) is
state-dependent on the first scenarios run after a clean-room init and
passes on re-run — same behaviour on main before this change; S18 and
the whole chain went green on the run reported above.
