# MBR — Complete Technical Audit & Project Assessment

**Project:** Maa Baglamukhi Resort Management System (MBR)
**Repo:** `https://github.com/sachiva-agents/MBR` · local `X:\agent\MBR` · head `04f1337` (2026-12-21)
**Prepared:** 2026-12-21 · Independent static audit (source inspection; no live database, no external services probed)
**Method:** 6 parallel deep-dive audits (API surface, money/business logic, database, frontend, integrations/dataflow, testing/completeness) + direct review of deployment, security, and git history. Every finding is cited to file:line. **Confirmed** = verified in source this audit. **Suspected** = plausible from code, needs runtime evidence. **Stale** = previously reported but no longer reproducible in current code.

> Scope limitation, stated up front: this machine has no reachable MariaDB for this schema and the ZKTime device / WASachiva gateway / printers are out of scope. Findings needing runtime evidence are marked **suspected** and listed in §20. Nothing here is a claim about live-data state except where git history proves it.

---

## 1. Executive Summary

MBR is a **functionally complete, production-used** resort management system: 13 core modules (front desk, POS/kitchen, banquet, housekeeping, inventory, double-entry accounts, payroll/ZK attendance, printing, WhatsApp notifications, reports, dashboards) are all wired end-to-end between a React 19 SPA and an Express 5 + MariaDB API, with **zero frontend calls to nonexistent endpoints** (330 distinct frontend API paths cross-matched against the 568 reachable backend routes, §7). The codebase shows ~2.5 months of intensive, audited development (322 commits, 50+ internal audit reports in `reports/`, money-integrity fix waves "M-F01…M-F10", schema-drift remediations).

However, the audit confirms it is **not yet safe for unsupervised financial operation**, for three structural reasons:

1. **A money regression landed on 2026-12-17** (commit `a1759b9`): the per-bill payment de-duplication that protects every booking/invoice/report/refund view from double-counting duplicate completed payments was silently deleted across five read paths. Note: the last confirmed live cleanup (`7c330cf`, 2026-10-26) already removed the 16 live dupe rows and its dry-run proved **0 remaining groups**, so the impact is **latent, not necessarily live** — any duplicate that exists or re-accumulates (manual re-capture, restored DB, pre-dedupe data) is now double-counted everywhere, including the cancel-refund figure that can over-refund cash. A one-day live-DB dry-run settles it (F-01, High).
2. **Core hotel money flows are non-transactional**: refund, advance, cancel, check-in, kitchen revenue posting, and token closing each issue multiple auto-committed statements with no row locks and no idempotency keys — any mid-flow crash or double-click orphans money or double-posts revenue (F-02 Critical, F-03 High).
3. **Operational safety nets are off or broken**: automatic backups are disabled by default with no retention or tested restore; the `repair:payments` and `seed` npm scripts point at files that don't exist; generated invoice PDFs are served over an unauthenticated `/uploads` static route (F-05, F-06, F-08, High).

What is **genuinely strong**: the double-entry ledger engine (atomic `BEGIN/COMMIT` with fault-injection-tested rollback), split-bill paise-exact math, payment idempotency via `GET_LOCK` + dedupe keys, the DB-backed print queue, ZKTime sync crash-safety, and a deep (if manual) test corpus. The system does not need re-architecture — it needs a focused **P0 hardening sprint (~10–12 dev-days)** followed by CI and a schema-shape unification pass.

**Go-live recommendation: CONDITIONAL GO** — after P0 (financial transactionality, dedupe re-application + live cleanup, backup enablement, `/uploads` auth, tooling fixes) and a live-DB verification pass (§25, §26).

---

## 2. Project & Business Overview

**What it is.** A single-resort, all-in-one operations system: front desk bookings/folios/advances, restaurant POS with KOT thermal printing and live kitchen boards, banquet events with GST invoicing, housekeeping, inventory (PO → GRN → stock ledger, chef issues, waste), a **double-entry accounts ledger** with bank reconciliation and GST returns, payroll fed by ZKTime biometric attendance, task assignment, role-based live dashboards, print management, and WhatsApp (WASachiva) booking/invoice messaging.

**Target user & deployment model.** The operator's **own local PC** at the resort (documented "zero-config launch"): MariaDB via XAMPP, Node + PM2, a dependency-free static proxy serving the built SPA on `0.0.0.0:4173` so hotel LAN devices/phones reach one URL (start.bat:29-46, ecosystem.config.js:1-40). There is **no cloud tier, no SaaS multi-tenancy** — each deployment is one property, one schema, one operator. This shapes every tradeoff below (LAN bind is a feature, not a leak; ZKTime/printer integrations are Windows-local by design).

**Roles & permissions.** Seven system roles + custom roles with per-module grants: `authMiddleware` re-verifies **per request** (users→roles→permissions join, `session_version` revocation, `custom`/`configured` RBAC matrix — src/middleware/authMiddleware.js:14-51). Frontend guards: `ProtectedRoute` + `RoleHomeRedirect` (each role lands on its own dashboard home).

**End-to-end money flow (the business spine):**

```mermaid
flowchart LR
  G[createGuest] -->|bookings+guests+rooms\nNON-tx, auto-commit| BK[(bookings)]
  ADV[updateAdvance] -->|GET_LOCK + idem dedupe\nmirror->bookings.advance| PAY[(payments)]
  FOL[folio entries] -->|FOR UPDATE tx| BK
  CO[checkOut] -->|tx, 409 on balance>0| BK
  POS[POS bill payment] -->|1 tx| PAY
  POS -->|Income row\nsaveOrder NON-tx| LEDGER[(accounts_transactions)]
  BNQ[banquet bill] -->|single-row tx, NO ledger write| BNB[(banquet_bookings)]
  LEDGER -->|read-side UNION + dedupe| ACC[Accounts views]
  PAY -->|read-side SUM (dedupe REGRESSED)| ACC
```

Key structural fact (Integrations audit): **banquet money lives only in `banquet_bookings` rows** — there is no `accounts_transactions` write anywhere in the banquet controllers; the accounts summary picks it up read-side via `SUM(grand_total) WHERE payment_status='paid'` (AccountsModel.getSummary:534-539). Dashboards use a *different* predicate (`total_amount`), so two "today's banquet income" numbers can disagree (§10, F-11).

---

## 3. Actual Technology Stack (verified in source, vs. documented)

| Layer | Documented | Actual (verified) | Verdict |
|---|---|---|---|
| Frontend framework | React 19 + Vite | React 19.2, `vite: npm:rolldown-vite@7.2.5` override, Tailwind 4.1, Ant Design 6.3 | ✅ — but **antd is effectively unused** (only import is inside dead `otherBooking.jsx`); the real system is Tailwind + hand-rolled components |
| Realtime | "socket.io-client" (README) | **No socket.io-client dependency.** `utils/restaurantSocket.js`/`housekeepingSocket.js` inject the backend's `/socket.io/socket.io.js` as a `<script>` and drive `window.io` with a refcount | ⚠️ README inaccurate; works, but unpinned & global-state dependent (F-22) |
| HTTP client | axios | axios 1.13; shared `src/api.js` (15s timeout, Bearer + audit-header interceptors, 401-clear, transient retry). **Plus a divergent second client inside `BookingFlow.jsx`** (60s, missing `X-Audit-User-Email` audit header, no retry) | ⚠️ F-23 |
| Invoice PDF | "html2canvas → jsPDF" | Both: backend pdfkit services (`invoicePdfService.js`, `banquetInvoicePdfService.js`, thermal) **and** frontend html2canvas+jsPDF for download | ✅ (dual path by design; both must stay visually consistent) |
| Backend | Express + MySQL | Express 5.2.1, mysql2 3.17 promise pool, helmet, express-rate-limit (auth 10/15min, token 120/15min only — no global limiter) | ✅ |
| Auth | JWT + roles | bcryptjs cost-12, 7-day JWT in localStorage, per-request DB RBAC + session-version revocation; no refresh/rotation | ✅ with caveats (F-19) |
| Payments | "Razorpay keys" listed as optional prerequisite | **Zero occurrences of `razorpay` in backend src; no SDK in package.json.** `.env` carries dead `rzp_*` config. Generic "payment-gateway settings" CRUD in accountsController.js:2470+ only | ❌ **Not implemented** — README overstates (F-24) |
| Google OAuth | Keys in `.env.example` | Empty values, zero code paths in auth/routes/frontend | ❌ Stub only (F-25) |
| WhatsApp | "WASachiva gateway" | Complete: outbound Bearer API, 10s timeout, HAG-13 circuit breaker (60s open, probe re-arm), hourly admin-notice throttle, `WHATSAPP_OUTBOUND_DISABLED` guard. **No dedupe, no delivery-receipt polling, no gateway rate limit** | ✅ w/ caveats (F-17) |
| ZKTime | "zkteco-js device sync" | Complete: TCP protocol (4380/4370), 15-min auto-sync/4h window scheduler, PID-lock file, duplicate-punch resolution, `deleteAfter:false` auto path. Device password in DB plaintext (default `00000000`), unencrypted LAN TCP | ✅ w/ caveats (F-04, F-26) |
| Printing | "thermal + A4" | DB-backed `print_queue` (2s poll, priority, 3 retries), `pdf-to-printer` — **Windows-only, no non-Windows fallback**; boot-time `flushPendingJobs` re-queues in-flight jobs → duplicate prints after restart (F-18) | ✅ w/ caveats |
| DB | "MariaDB/MySQL" | MariaDB 10.4+/XAMPP; ~150–160 effective tables; InnoDB; `utf8mb4_unicode_ci` on declared DDL, **server-inherited collation on 101 of 120 engine-less app DDL blocks** (measured) | ⚠️ F-07 |
| Infra | — | PM2 (2 apps), custom zero-dep static+proxy server, XAMPP MariaDB, no cloud, no CI | §13 |
| Deps to prune | — | Frontend: `date-fns`, `country-state-city`, `antd`, `react-big-calendar` (all only imported by dead files), `jsonwebtoken` in a frontend manifest (used only by test scripts that boot the backend) | F-20 |

---

## 4. System Architecture

```
Browser SPA (dist on 4173 via static proxy; dev: Vite 5173)
  │  same-origin /api + /socket.io  ─►  Express 5 API (127.0.0.1:5002, TRUST_LOCAL_PROXY)
  │                                    ├─ 52 app.use mounts over 35 route modules (568 reachable routes)
  │                                    ├─ per-request authMiddleware (DB RBAC join, session_version revocation)
  │                                    ├─ auditLogger middleware (sensitive-key masking, 8KB JSON cap)
  │                                    ├─ slow-request/error JSON logger (prod, API_SLOW_MS=1500)
  │                                    ├─ services: PrintQueue (DB-backed), backupScheduler (opt-in, 60s tick),
  │                                    │            zkAutoSync (15min), dynamicSettings (DB→env→default precedence, live re-patch)
  │                                    └─ 40+ models: per-table CREATE-IF-NOT-EXISTS + ensureColumn portable migrations
  └─ MariaDB (resort_management*, single schema, utf8mb4)
```

**Organizational patterns.** Controller-centric: `src/controller/*` owns logic, `src/models/*` own DDL + queries, routes are thin except `reportsSuiteRoutes.js` (1,652 lines — 33 report keys with aggregation SQL in the route file, the largest logic-in-routes offender; see §6). The `dynamicSettings` service gives admins in-app connector configuration (DB row → `.env` → default precedence, live re-patch without restart) — a genuinely nice zero-config property.

**Boot:** `index.js` → `initializeDatabase()` (create-database-if-missing, apply `schema-v4.sql` with `multipleStatements`, then ~35 per-model `ensureSchema` steps, role/seed bootstrap; production is strict, dev swallows failures) → listen → prime `dynamicSettings`, start print queue / backup scheduler / ZK auto-sync. Startup refuses to proceed in production with a short/absent `JWT_SECRET` and with an empty users table unless bootstrap admin vars are set (index.js:24-27, src/app.js:197-212).

**Known structural hazards** (details in §8/§9/§12):
- **No single schema owner**: `schema-v4.sql` + 3 migration files + ~70 app-level `CREATE TABLE IF NOT EXISTS` + scattered `ensureColumn` — first-writer wins per install (F-07).
- **Global `io`** (`global.io` in app.js:61) — socket emits are un-namespaced, fire-and-forget; no auth on socket connections (board data is role-visible on any connected client until the browser's route guard hides it — acceptable for single-LAN, flagged in §12).
- **Fire-and-forget side effects** in the hot paths: WhatsApp `setImmediate` after booking create, print queue enqueue after KOT — a failure there never fails the main request (by design), but means money/revenue posting and messaging have different durability (F-03).

---

## 5. Frontend Audit (React SPA, `Maa-Baglamkhi-Resort-frontend`)

**Structure.** `src/pages/*` (67 top-level dirs, one per module) + `src/components/*` (per-module folders) + `src/services/*` (8 domain services, 616 lines) + `src/api.js` as the canonical axios client. Routing in `src/App.jsx` with role-guarded `protect()` wrappers.

### 5.1 Strengths
- **One canonical API client** (`src/api.js`): 15s timeout, Bearer + `X-Audit-*` header interceptors, 401-clear-and-redirect, transient retry ≤3. **117 files import it; zero raw `fetch` calls anywhere in `src/`.** This is the single best architectural property of the frontend.
- **Post-refactor dashboards:** the recent `RoleDashboardShell` (commit `485ad41`) now underpins 8 of 9 role dashboards; `useDashboardAutoRefresh` (30s poll, visibility-gated) standardizes refresh.
- **Reports module** is the cleanest area: `ReportCharts/ReportFilters/ReportTable/ReportTypeSelector` + `reportCsv.js` with CSV-injection guarding (unit-tested).
- **No `dangerouslySetInnerHTML` anywhere.** `innerHTML` use is confined to three print utilities, all behind `escapeHtml`; the one interpolation risk (`printKOT.js:280`) interpolates only a hardcoded SVG constant — safe.
- **Responsiveness is tested**, not just claimed: `ui-compatibility.spec.js` asserts 1440/1024/390 viewports; `index.css` carries explicit `@media` grid rules; 79 components use Tailwind `md:/lg:/max-` breakpoints.
- **Money math on the client is display-only** where it matters: banquet `banquetTotals()` and POS `recalculateInvoiceTotals()` are re-validated server-side within 1 paisa on save (Business-Logic audit §9).

### 5.2 Confirmed issues (prioritized)

| ID | Sev | Finding | Evidence |
|---|---|---|---|
| F-23 | **High** | `BookingFlow.jsx` (7,482 lines — the app's largest and most-used component) maintains a **second axios client** with divergent interceptors: 60s timeout, missing the shared transient-retry, and **omits the `X-Audit-User-Email` header on every upload/document call** — so a material class of audit-log rows are attributed to an unknown actor. The file also imports the shared `API` (line 151), mixing both clients. | `src/components/Hotel/BookingFlow.jsx:52,59-83,151` |
| F-27 | High | **~15,000+ committed dead lines**: the retired Hotel wizard chain (12 files, ~5.6k lines: `Guest.jsx`, `otherBooking.jsx`, `Advance.jsx`, `CollectPayment.jsx`, `AllBooking.jsx` 1,376L, `BookingHistory.jsx` … — verified **zero live importers**; `Hotel.jsx:1086-1089` routes `all-bookings`/`booking-history` into `BookingFlow`), the unreachable `InventoryDashboard.jsx` (5,067L) + `InventoryFlow.jsx` (1,629L) chain (`/inventory` → `InventoryHubPage`, `App.jsx:317`; the 5-line `InventoryPage.jsx` wrapper is the only importer of the 5k-line file), 8+ orphan components, 14 dead CSS files, `src/assets.zip` (1.1 MB old snapshot inside the tree), and a 146 KB `routes.json` probe dump. | `git ls-files` + grep, verified this audit |
| F-28 | Med | **Client-side money math that can disagree with the backend:** `banquetUtils.js:164` hardcodes a **5% GST fallback** when the field is blank; `Accounts.jsx:1609` computes `netPayable = gstCollected − gstPaid` for the GST-return screen client-side; `Payment.jsx:1120-1145` persists POS qty changes item-by-item and silently falls back to local state on failure (user sees a total the server never recorded). Server re-validation catches most on save, but *displayed* totals can diverge from invoices. | frontend audit §3, §9 |
| F-29 | Med | **Ghost `username` localStorage key:** 8 files read `localStorage.getItem("username")` (`BookingFlow.jsx:1467`, `Payment.jsx:197`, `MyAttendance.jsx:136`, four Housekeeping modals, `Assignments.jsx`) but **nothing writes it** — audit fields like `loggedBy` silently fall back to `"Staff"`/empty. | grep-verified |
| F-30 | Med | **Dashboard notifications live in per-email localStorage** (`dashboardNotifications.js`, key `hotel_dashboard_notifications:<email>`): never synced across tabs/devices; a user on PC + phone sees divergent notification sets. Booking drafts (`bookingSession.js`) have the same multi-device staleness hazard. | frontend audit §2 |
| F-31 | Med | **Hand-rolled toast state in 13 files** (`useState` + 4s timer in `BookingFlow`, `Accounts`, `BankReconciliation`, 8 Inventory pages…) while `react-toastify` is used only in `Dashboard.jsx` — no shared feedback layer, three divergent error-copy patterns. | frontend audit §5 |
| F-32 | Low | `ProtectedRoute` + `RoleHomeRedirect` each re-`GET /auth/me` **on every pathname change** (N+1 auth calls across deep link trees); `isValidSession` duplicated verbatim in both. | `ProtectedRoute.jsx`, `RoleHomeRedirect.jsx` |
| F-33 | Low | 1-line alias `ReceptionDashboardLayout.jsx` re-exporting `RoleDashboardShell`; `NewDash.jsx` (171L) imported nowhere; `Kitchen/Kitchen.jsx` 3-line re-export of `pages/Kitchen` imported nowhere. | frontend audit §7 |
| F-34 | Low | Mixed-framework noise: 4 icon libraries (react-icons in ~100 files, lucide in 4, fa icons throughout), Tailwind as de-facto system with antd nominally present; Hinglish user-facing string leaked into `Accounts.jsx:1729` ("collected GST aur payable…"). | frontend audit §9 |
| F-22 | Low | Socket integration is **script-tag injection of the backend's `socket.io.js`** (`window.io` + refcount), not a pinned client dependency; no reconnect-resync semantics beyond the 4s kitchen poll. Kitchen boards have no catch-up if a socket event was missed mid-disconnect (poll covers it, with ≤4s lag). | `utils/restaurantSocket.js`, `Kitchen.jsx:166` |

**Frontend verdict:** structurally sound API layer and dashboards; the dominant risks are concentration in the god-component `BookingFlow.jsx`, a very large dead-code mass that inflates review surface, and client-side financial display math that must be kept visually consistent with backend re-computation.

---

## 6. Backend Audit (Express API)

### 6.1 Architecture & patterns
- **Per-request RBAC is the standout**: `authMiddleware` (src/middleware/authMiddleware.js:53-82) re-queries `users→roles→permissions` **on every request**, enforces `session_version` matching (role/permission changes invalidate issued tokens immediately), and applies a 30-line module-grant matrix with sane carve-outs (housekeeping read of room-blocks for maintenance planning, waiter kitchen-ticket-as-restaurant-create, staff fallbacks). This is stronger than the cookie-less JWT-in-localStorage pattern most peers use.
- **Error handling** is centralized (`errorHandler.js` `errorMiddleware`/`notFoundMiddleware` last in chain); process-level `unhandledRejection`/`uncaughtException` are logged and **don't kill the process** (index.js:9-16) — deliberate, and correct for a single-box host.
- **Audit logging** is real: `auditLogger` middleware masks `password/token/authorization` keys, caps JSON at 8 KB, and records `X-Audit-Action/Source/Email` — but is amplified by F-23 (missing audit email on the second axios client) and F-07 (audit_logs table has **no uniform schema owner**, §8).
- **Performance instrumentation exists**: slow-request JSON logger in production (src/app.js:85-104, `API_SLOW_MS` threshold 1500 ms).
- **Latent bug class (confirmed):** `AuditLogModel.js:6,70,141,156,171` and `MenuRecipeModel.js:5,164,284` call `db.promise()` — but `src/config/db.js:135` *exports the promise pool itself*, so `db.promise()` throws `TypeError` on the installed mysql2. `RestaurantModel.js:2` even carries a comment documenting this. Both models are **currently unreferenced** (grep: zero importers; app.js:314 boots `MenuItemIngredientsModel` instead), so this is dead code — but re-wiring either (the richer audit model in particular) is a guaranteed 500 on every audited request. **Delete or fix now.**
- **Logic-in-routes offender:** `reportsSuiteRoutes.js` (1,652 lines) holds all 33 report aggregations inline; `reportsRoutes.js` and `reportRoutes.js` mount separately (`/api/report` is a dead alias with **no frontend callers**). Three near-duplicate report route files coexist.

### 6.2 Confirmed backend issues (registry in §19; summary here)

| ID | Sev | Finding | Evidence |
|---|---|---|---|
| F-01 | **High (was Critical)** | **Payment-dedupe regression** (2026-12-17, `a1759b9`): the per-bill `MAX(id)` dedupe protecting payment sums was deleted from `bookingController.paymentsJoin:187-195`, `getBookingWizardDataById:385`, `InvoiceModel.getCustomerInvoice:~299`, `folioTotals.getAdvancePaid:278`, `reportController.daywise:22-27`, and the accounts petty-cash subquery. `git show a1759b9` proves the deletion (verified). **Importantly, the live DB is not currently in error:** commit `7c330cf` (2026-10-26) documents a one-shot live cleanup that removed the 16 then-live dupe rows and its dry-run proved **0 remaining groups** — so the "40" figure is the *test-fixture* seed count (`test/payment-dedupe-cleanup.test.js`), not a live count. The regression is therefore a **latent correctness bug, not an active skew today**: the write-side idempotency (M-F10 `GET_LOCK`+dedupe keys) still blocks new dupes on the main payment paths, but the read paths now double-count *any* dupe that exists or re-appears (a restore from a pre-cleanup dump, a manual re-entry, or the ~16 rows if a rollback reintroduced them) — and the cancel-refund `received` figure would over-pay. Re-verify on the live DB before rating it Critical vs High. | §19 |
| F-02 | **Critical** | **Non-transactional money flows**: `refundBooking` (bookingController.js:2290 — `FOR UPDATE` with no `BEGIN`, so the lock releases immediately; refund INSERT + rollup UPDATE are separate auto-commits, no idempotency); `updateAdvance` (:2348 — check-then-insert window, dedupe advisory only); `cancelBooking` (:2560 — status flip committed *before* the refund insert; `.catch(()=>resolve(null))` at :2604 swallows read failures); `createGuest` (:670 — 6+ auto-commit statements, mid-failure orphans the booking); `checkInBooking` (:2510 — status + room updates untied). | §19 |
| F-03 | **High** | **Kitchen revenue double-post**: `kitchenController.saveOrder` (:271) recomputes the amount **server-side from the persisted `kitchen_orders.items`** (correct — not client-trusted; my earlier "client-side amount" framing was wrong) but INSERTs an `accounts_transactions` Income row then UPDATEs `kitchen_orders`→'Saved' with **no transaction, no re-save guard, no idempotency key** — a retried/double-clicked save (the status flips only on the second call, so both INSERTs pass the read) double-posts restaurant revenue. | §19 |
| F-05 | High | **Broken operator tooling**: `npm run repair:payments` → `repair-payments.js` and `npm run seed` → `seed-runner.js` **do not exist** (verified on disk; `git log --all` shows they were never committed). The real tool is `scripts/cleanup-payments-dupes.js` — which is exactly what F-01 requires re-running. | §19 |
| F-09 | High | **Banquet cancel leaves inconsistent money fields**: `banquetBookingsController.js:678` sets `status='cancelled', balance=0, balance_due=0` without recomputing `advance`, `refund_amount`, `net_received`, `payment_status` (the refund path :700-770 *does* recompute, transactionally) — a cancelled banquet retaining its advance shows stale status and the retained advance is neither refunded nor credited. | §19 |
| F-10 | High | **`processBillPayment` dead-ends partial settles** (RestaurantModel.js:1305-1316): the "any completed payment row → 409" guard fires even after `settlePendingBill` legitimately paid part of a bill (`payment_status='partial'`), so **POS can never collect the remainder**. Symmetric block on full settlement. Fix: reject only when `SUM(paid) ≥ total`. | §19 |
| F-11 | Med | **Divergent income definitions**: dashboardController aggregates banquet income on `total_amount` while AccountsModel.getSummary:534-539 uses `grand_total WHERE payment_status='paid'`; cancelled-stay treatment differs by query. Same tables, different predicates → "today's banquet income" can disagree between the two screens. (Legacy `restaurant_bills` branch in AccountsModel is read from a table whose sync is now a no-op — restaurantController.js:847 — stale by design.) | §19 |
| F-12 | Med | **Banquet money never touches the ledger**: no `accounts_transactions` write in any banquet controller (grep-confirmed); the double-entry system structurally omits banquet P&L — by design or oversight, it must be documented and, for a "double-entry ledger" system, likely extended. | §19 |
| F-13 | Med | **Banquet split-bill race** (restaurantController.js:1509-1590, non-batch legacy path): `createSplitBill` INSERTs with no lock while `processBillPayment` locks only `tokens`+`bills` — a concurrent admin-split during POS settlement can record split-path money twice. | §19 |
| F-14 | Med | **KOT ↔ bill drift**: items added after the KOT prints don't update `kitchen_orders.items` (the `syncRestaurantOrdersToKitchen` call in `kitchenController.js:176` is **commented out**) — kitchen cooks the original KOT, POS bills the current items, with no reconciliation job. | §19 |
| F-15 | Med | **`tokenController.closeTokenByTable` (:215)**: UPDATEs `tokens` then INSERTs the `accounts_transactions` income row, non-transactional — a crash between the two **loses** revenue (re-close is a no-op; the M-F04 comment acknowledges this). | §19 |
| F-16 | Med | **`settlePendingBill` legacy-shape risk**: the two coexisting `invoices` DDLs (schema history) mean a legacy-shaped row lacking `paid_amount`/`balance` can 500 inside the settle path. | §19 |
| F-17 | Med | **`refundBooking` no idempotency + double-counted `received`** (see F-02/F-01): the cancel-refund figure is computed as `SUM(all completed non-refund payments)` — with dupes present it over-refunds (HAG-212 §3.9 measured ₹10 over-refund on 7100 vs 7000). | §19 |
| F-18 | Low | **Print restart duplicate**: `PrintQueue.flushPendingJobs` (PrintQueue.js:332-345) re-queues `processing` jobs at boot with no knowledge whether the printer already received them — restarts mid-KOT duplicate tickets. Also: `flushPendingJobs` is fire-and-forget inside `start()` (no await). | §19 |
| F-19 | Low | **Dead payroll engine + dead seed**: `SalaryModel.js:26` hardcodes Late = 90% (vs the live settings-driven 50% contract in `attendanceController.getPayPercentages`, test-locked by `pay-rules.test.js`); `ChartOfAccountsModel.seed()` (:52-58) emits `INSERT INTO … (0,1,2,…)` — invalid SQL, never called. Both are re-wiring traps. | §19 |
| F-20 | Low | **Duplicated divergent `round2`** (`accountsController.js:58` adds EPSILON pre-scale — asymmetric for negatives) vs the canonical paise-safe `round2` in `folioTotals.js`; boundary values (1.005, −1.005) can differ by 1 paisa across screens. `buildInvoicePayload` (InvoiceModel.js:643-703) mixes "additive" and "take the larger" paid-amount logic between two lines of the same object. | §19 |
| F-21 | Low | **AccountsModel legacy dedupe** (`description|amount|date`, :332) would silently collapse two legitimate identical same-day rows; **no live route uses that function** (the live path is accountsController:945 on modern tables) — flagged for deletion, not a live bug. | §19 |

### 6.3 Verified-correct backend areas (with test evidence)
- **Double-entry integrity**: `withLedgerTransaction` (accountsController.js:~100-150) wraps *every* ledger write in BEGIN/COMMIT + ROLLBACK on a dedicated connection; `recordLedgerTransaction` posts exactly two balanced legs; the `postedJournal` gate (`SUM(debit)=SUM(credit) AND COUNT(DISTINCT entry_type)=2`, :285) guards all revenue/expense reads. Fault-injection tested: `accounts-ledger-loss.cjs` forces a mid-edit failure and asserts ledger integrity.
- **Split-bill math (M-F09)**: `saveRestaurantBill` recomputes paise-exact shares (`floor(a/n) + i<(a%n)`), rejects client totals off by >1 paisa, blocks settled bills. Group-conservation guard M-F03 (RestaurantModel.js:1321-1367) caps group-paid at group-billed + 0.01.
- **Payment idempotency (M-F10)**: `GET_LOCK(SHA256(scope),5)` cross-worker serialization, `idem:` reference-key 409-on-mismatch, 5-minute same-amount dedupe; rollups fire only on real inserts. `payment-dedupe-cleanup.test.js` proves the cleanup is idempotent (38 dupes out, 0 in on re-run).
- **Banquet money math**: paise-rebuilt `buildFinancialSnapshot`, `validAmounts` guards (discount ≤ gross, refund ≤ advance, netReceived ≤ grand), transactional `refundBanquetBooking` with cumulative cap and no-advance-shrink (M-F08).
- **Check-out** (`checkOutBooking:2529`): transactional `FOR UPDATE`, 409-with-`remainingAmount` when balance > 0, status + rooms→cleaning committed atomically.
- **Inventory GRN**: single-transaction vendor inward (stock += qty, ledger row, PO→'GRN Received'); `getStockLedger` opening-balance derivation avoids drift accumulation.
- **Payroll live engine**: paise-cumulative `estimateSalary`; `createPayment` UNIQUE(employee_id, month) + paise-validated amounts + deductions ≤ gross; draft-only updates with `<=>` optimistic guard.

---

## 7. Complete API Inventory & Audit

**Inventory scale (measured, not estimated):** 52 `app.use` mounts over **35 route modules** (41 sub-routers reach the live stack — the remainder are direct `app.get` handlers like `/api/health`).
- **484 literal endpoint registrations** across the 35 route files (239 GET, 117 POST, 68 PUT, 43 DELETE, 13 PATCH, 4 `router.all(`) — the earlier "447/458" undercounts because bare-verb and `router.all(` forms were under-grepped.
- **Alias mounts double 6 modules** (`/api/hotel`+`/api/booking`, `/api/dining`+`/api/web/dining`, `/api/room-service`+`/api/roomservice`, `/api/invoices`+`/api/invoice`, `/api/notifications`+`/api/notification`, `/api/employees`+`/api/employee`) → **+84 duplicated registrations**.
- **Require-time stack walk of the live Express 5 app** (Node, no DB — the pool is lazy; run twice, stable): **568 reachable verb+path routes**. Reconciliation: 484 literal registrations + 84 alias doubles = 568, matching the live walk exactly. **The "≈600 routes" figure is consistent with this: 568 distinct registrations, and HEAD/OPTIONS are additionally *served* by Express dispatch on GET routes without separate layer entries — so "≈600" is the right order of magnitude for the full surface.**
All 35 modules are mounted (`src/app.js:108-154`); **no route module is unmounted; no frontend call targets a nonexistent endpoint** (330 distinct frontend literal paths + alias families matched to 0 residual misses — the 8 "misses" all resolve to wildcard `:sectionKey`/`:key` handlers). The 84 alias-doubled registrations are the primary "duplicate API" finding: 12 of 35 mount prefixes exist twice by design (compat aliases); the 568-reachable surface is what the OpenAPI spec in §7 should enumerate.

| Mounted prefix (alias) | Module | Endpoints / notes |
|---|---|---|
| `/api/auth` | authRoutes | login/register/me + Google (stub). Public, rate-limited 10/15min |
| `/api/users` | userRoutes | CRUD, change-password, `/me`; admin-managed; per-request RBAC |
| `/api/hotel` + `/api/booking` (alias) | bookingRoutes | largest: bookings, folio, group, room-block, guest-profile, tariff, pax, advance, refund, wizard, invoice-pdf; RBAC matrix with housekeeping/waiter carve-outs |
| `/api/restaurant`, `/api/dining` + `/api/web/dining` (alias) | restaurantRoutes / diningRoutes | tables, tokens, bills, split-bills, payment-board, waiter-performance, menu; **web/dining = public reservation-code flow** |
| `/api/room-service` (+ alias), `/api/room-service-delivery` | roomService* | delivery board (socket-fed) |
| `/api/waiter` | waiterRoutes | waiter queue |
| `/api/accounts` (~40 endpoints) | accountsRoutes | double-entry ledger, bank reconciliation, petty cash, GST, vendor payments, profit centres — **the M-F money-fix wave lives here** |
| `/api/banquet` | banquetRoutes | halls, pricing, bookings, v4 schema shim (`:42-53`), invoice + WhatsApp |
| `/api/attendance`, `/api/zk` | attendanceRoutes, zkRoutes | ZKTime machines, pulls, sync; device contract tested without a device |
| `/api/reports`, `/api/report` (**dead alias**), `/api/reports-suite` | 3 report files | 33 report keys (JSON+CSV); **aggregation SQL lives in `reportsSuiteRoutes.js` (1,652 lines) — the largest logic-in-routes offender** |
| `/api/assignments` | assignmentRoute | thinnest module |
| `/api/dashboard` | dashboardRoutes | metrics/charts (divergent predicates vs AccountsModel — F-11) |
| `/api/token` | tokenRoutes | token issuance + writes; dedicated 120/15min rate limiter |
| `/api/payment` | paymentRoutes | idempotent M-F10 capture (`GET_LOCK` + `idem:` keys) |
| `/api/invoices` + `/api/invoice` (same router) | InvoiceRoutes | customer invoice + PDF |
| `/api/kitchen`, `/api/chef` | kitchenRoutes, chefRoutes | KOT create/save/cancel/status (**saveOrder non-tx — F-03**) |
| `/api/notifications` (+ alias) | notificationRoutes | in-app notifications |
| `/api/inventory`, `/api/inventory-masters`, `/api/menu-recipes` | inventory* | items/PO/GRN/stock ledger/audit/transfer/chef-issues/waste; 8 masters sections; 16+13 transaction sites (strongest module) |
| `/api/audit-logs`, `/api/settings`, `/api/backups` | | audit read; in-app connector config (HAG-23); backup admin |
| `/api/housekeeping` | housekeepingRoutes | rooms/status/assignee/parameters/inspections/lost-found/roster/costing/completed-cleaning |
| `/api/salary`, `/api/employees` (+ alias), `/api/roles`, `/api/payroll` | | payroll engine + employee/role management |
| `/api/print` | printRoutes | print queue admin |

**Route-layer quality findings (all verified):**

- **Dead/duplicate mounts**: `/api/report/*` has **no frontend callers** — pure alias waste; `/api/web/dining` is an intentional public alias. `DEAD-ROUTES.md` "22 GAP" finding is **stale** — all 22 now have live frontend callers (verified).
- **Input validation** happens controller-side (`Number()`, range checks, 400/404/409). Money paths are the most-validated (paise rejects, `validAmounts`, `GET_LOCK`). **Weak spots**: `saveOrder` posts the amount recomputed server-side but with **no idempotency/re-save guard** (F-03); `refundBooking` caps only by positivity (bookingController.js:2295) — add a server-side `≤ balance` check in the P0 sweep; `createGuest` has no server cap on pax/room counts.
- **Response shapes**: dominant contract is `{success, data, message}`; ~30% of handlers return raw JSON directly; `reportsSuite` mixes CSV streams with JSON envelopes. Not a defect — document as the OpenAPI contract.
- **Hardcoded secrets in routes: none** — all resolve via `dynamicSettings` (DB row → `.env` → default).
- **Guaranteed-500 paths**: only the two `db.promise()` landmines (§6.2) — both dead modules.

**Recommended OpenAPI grouping** (one spec, tag-per-resource): `auth` · `users/roles` · `hotel.{bookings,folio,groups}` · `restaurant` · `kitchen/chef` · `banquet` · `accounts` · `inventory` · `housekeeping` · `payroll/attendance/zk` · `reports` · `notifications/whatsapp` · `settings/backup` · `print` · `public (web-dining, health)`. Serve a swagger-ui (admin-gated) from the API and mirror the 35 modules into a Postman collection to close the documentation gap.

---

## 8. Database Architecture & Audit

**Effective schema: ~150–160 tables** in one physical schema (`resort_management*`). Sources: `schema-v4.sql` (81 `CREATE TABLE IF NOT EXISTS`), 3 migration files (+20 tables), and ~70 more `CREATE TABLE IF NOT EXISTS` in `src/models/*.js` + scattered `ensureColumn` portable migrations. No local DB was reachable from this host, so all DDL findings are static; collation/engine on the *live* schema is **suspected** until probed.

### 8.1 The dominant structural risk: "first-writer-wins" table shape

The same table is `CREATE TABLE IF NOT EXISTS`-defined by **multiple files with incompatible column sets and types**. On a clean install the DDL that runs *first* silently wins; on a live DB every later shape is a no-op. Confirmed shape conflicts (all verified by reading the DDL):

| Table | Conflicting definitions | Consequence of the losing shape |
|---|---|---|
| `bills` | `schema-v4.sql:596` (ENUM `payment_method`, DECIMAL(12,2)) vs `RestaurantModel.js:190` (VARCHAR, DECIMAL(10,2), INT PK, camelCase cols) | app writes `payment_method='credit'` (restaurantController.js:1135) — an ENUM member only in the v4 shape; a legacy-shape win throws "Data truncated" 500 (restaurantController.js:654 documents it) |
| `kitchen_orders` | `kitchen.js:12` (INT PK, `status VARCHAR(50)`='Pending', no engine/collate) vs `schema-v4.sql:666` (BIGINT PK, `status ENUM`) | controller writes 'Pending'/'Saved'/'Cancelled'; `WHERE kot_no=?` (kitchenOrderSync.js:25) only works if that column/index exists — which depends on which shape won |
| `invoices` | `schema-v4.sql:838` (BIGINT, `invoice_no` UNIQUE + indexes) vs `InvoiceModel.js:163` (INT PK, no `booking_id` index) vs `InvoiceController.js:66` (a third shape) | 3 coexisting DDLs |
| `audit_logs` | `schema-v4.sql:1302` vs `AuditLogsModel.js:13` (adds `idx_module`) vs `AuditLogModel.js:7`+`auditLogger.js:122` (`endpoint`,`http_method`,`ip_address`, `idx_audit_endpoint`) | the live writer (`auditLogger`+`AuditLogsModel`) and the richer-but-dead `AuditLogModel` disagree on columns; `DATE(created_at)` range scans (AuditLogModel.js:141) can't use any index → full-scan of the highest-churn log table |
| `app_settings` | **4+ shapes** (`BootstrapModule:17`, `settingsModel:49`, `dynamicSettings:107`, `backupController:91`) | the HAG-23 live connector table |
| `print_queue`/`print_logs`/`token_items` | `PrintLogModel:41` vs `PrintLogsModel:34`; `TokenModel:38/48` vs v4 | |

**Recommendation:** fold all app-level DDL into a single owner (`schema-v4.sql`), as `20261018_accounts_schema_drift.sql` already did for the 9 accounts tables, and delete the losers. This is the single biggest maintainability/consistency fix in the whole system.

### 8.2 Engine / charset / collation (the known trap is still live)
- No MyISAM anywhere; declared DDL uniformly uses `ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci` (186 clauses) and the DB is created `utf8mb4_unicode_ci` (app.js:222).
- **However 101 of 120 app-level `CREATE TABLE IF NOT EXISTS` blocks omit `ENGINE=`** (measured: 19 with ENGINE, 101 without; e.g. `kitchen.js:12`, `AccountsModel.js:165`, `UserModel.js:17`, `InventoryModel.js:283`, `BanquetModel.js:86/98`, all `hk_*` tables). Those inherit the **server** default — on stock MariaDB 10.4 that's InnoDB/utf8mb4 but collation follows `character_set_server` (`utf8mb4_general_ci`). **So the historical `general_ci` trap still silently applies to exactly those engine-less tables**, while v4 tables are `unicode_ci`. The code already hedges around it with explicit `COLLATE utf8mb4_general_ci` CAST-joins in 20+ room-number predicates (`Housekeeping.js:468-714`). **Fix: add `ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci` to every app DDL, then remove the COLLATE hacks once live DBs are uniform.**

### 8.3 Foreign keys — money tables are orphan-prone
v4 carries FKs on ~44% of tables (36/81). **The money tables have essentially none:** `payments` (v4:812-833 — nullable `booking_id`/`bill_id`/`invoice_id`/`banquet_booking_id`, **zero FKs**), `accounts_transactions` (flat journal, no reference to anything), `bills` (no FK on `room_booking_id`/`order_id`/`token_id`/`folio_entry_id`), and every 20261016 legacy-bridge table (`guests`, `advance_payment`, `payment_history`, `restaurant_bills`, … — no FKs; `register` is the legacy identity table vs v4 `users`). **Consequence: deleting a booking can leave `payments`/`accounts_transactions`/`payment_history` rows orphaned; admin `DELETE FROM payments` (accountsController.js:1746) is unguarded with no FK → orphaned `payment_history`/`bills.paid_amount` rollups.** Recommend app-level delete guards (or real FKs where the legacy bridge allows) so money rows can't dangle.

### 8.4 Index gaps on high-churn tables (confirmed vs queries in models)
Recommended DDL (wrap in the existing `addColumnIfMissing`/`addKeyIfMissing` helpers — several columns only exist where the app-shape/`ensureColumn` won):
```sql
ALTER TABLE kitchen_orders      ADD KEY idx_ko_kot_no (kot_no);           -- kitchenOrderSync.js:25
ALTER TABLE kitchen_orders      ADD KEY idx_ko_status_created (status, created_at);
ALTER TABLE bills               ADD KEY idx_bills_token_entity (token_id, entity_type);  -- restaurantController.js:664/782/871
ALTER TABLE payments            ADD KEY idx_payments_banquet (banquet_booking_id);
ALTER TABLE payments            ADD KEY idx_payments_booking_type (booking_id, payment_type);
ALTER TABLE print_queue         ADD KEY idx_pq_status_pri (status, priority, created_at);
ALTER TABLE print_logs          ADD KEY idx_pl_type_status (print_type, status);
ALTER TABLE audit_logs          ADD KEY idx_audit_created (created_at);     -- DATE() range + GROUP BY
ALTER TABLE accounts_transactions ADD KEY idx_acct_date_type (date, type);
ALTER TABLE token_items         ADD KEY idx_ti_token (token_id);
ALTER TABLE hotel_folio_entries ADD KEY idx_hfe_booking (booking_id, entry_type);
```

### 8.5 Sequencing / UNIQUE constraints — the real race findings

| Sequence | Mechanism | Guard | Confirmed risk |
|---|---|---|---|
| `booking_code` | `BK-YYYYMMDD-<8hex>` (bookingController.js:665) | UNIQUE | 2³² space; on collision INSERT throws `ER_DUP_ENTRY` → transient 500, **no retry/backoff** |
| `invoice_no` | `HOTINV-YYYYMMDD-<bookingId>` deterministic | UNIQUE | **Design flaw:** any fresh second invoice for the same booking/day (re-issue after `removeDuplicateInvoices`, or banquet+room sharing `customer_id`) collides on UNIQUE and **hard-fails with no regenerate-on-collision logic** (F-35) |
| `kot_no` | `KOT-<insertId padded>` — INSERT NULL then `UPDATE` (kitchenController.js:94-104) | **no UNIQUE on `kot_no`** | After a data reset (IDs restart at 1) KOT numbers **collide silently**; `WHERE kot_no=?` then matches the wrong order. Two-step insert+update is also non-atomic (F-36) |
| `transaction_no` | `TXN-<Date.now()>-<rand0-999>` | UNIQUE | ~0.1% collision per ms-pair; concurrent ledger entries can 500 (safe only because `withLedgerTransaction` rolls back) |
| `token_code` | 24-bit random, UNIQUE | — | low risk (2²⁴) |

### 8.6 Backup / recovery — **reliability verdict: LOW** (confirmed in code)
`backupScheduler.js` (60s tick, `unref()`-ed) + `backupController.runBackup` (mysqldump `--single-transaction` → `/tmp/mbr-backups`, `.part`→rename; in-DB `mbb_backup_<stamp>` clone fallback when mysqldump is absent; `restore` pipes a dump through the `mysql` client after a `pre-restore_*` safety dump). Confirmed weaknesses:
- **Off by default** — `backup_settings` seeds `enabled=0, schedule_type='none'`; nothing auto-enables it. Most installs have **zero backups**.
- **No retention** — neither `/tmp/mbr-backups` nor the `mbb_backup_%` clone series is ever pruned; a full-disk failure takes down MariaDB's data dir with the "backup."
- **No off-site** — `/tmp` and the in-DB clones live on the *same disk/instance* as the live data; a data-dir corruption or `DROP DATABASE` wipes backup and original together.
- **Restore is untested and non-atomic** — pipes `.sql` with no transaction boundaries, no checksum/`mysqlcheck`, no restore drill in `scripts/` or CI; the pre-restore safety dump is in the same vulnerable dir.
- **Scheduler fragility** — a stuck `runBackup` (mysqldump hang, no timeout) blocks the whole tick with no recovery; a crash mid-dump can re-fire.
- **Clone fallback is not a consistent point-in-time** — it disables `FOREIGN_KEY_CHECKS` and copies per-table outside one transaction.
**Fix (P1):** default `enabled=1`, retention (keep N, `DROP` old `mbb_backup_%`), wrap the clone in one transaction, add a post-dump `CHECKSUM TABLE` and a nightly restore drill to a scratch DB (the test harness already has scratch-DB tooling).

### 8.7 Top-5 realistic data-corruption scenarios (evidence-linked)
1. **Double-posted kitchen revenue / double advances** via `saveOrder` (no idempotency/re-save guard — F-03; the amount is server-recomputed from `kitchen_orders.items`, so the defect is the missing guard, not untrusted input) and `updateAdvance` (check-then-insert window). No constraint catches it.
2. **Silent KOT-number collision after reset** (no UNIQUE `kot_no` — F-36) mis-syncs kitchen orders.
3. **First-writer-wins schema divergence** (§8.1) on a clean install → losing shape throws `ER_BAD_FIELD_ERROR`/truncation at runtime.
4. **Orphaned money rows on booking/payment deletion** (no FKs on `payments`/`accounts_transactions` — §8.3).
5. **Audit-logging crash + missing audit indexes** — if the dead `AuditLogModel` is ever re-wired, `db.promise()` throws on the installed mysql2 → every request 500s and its audit INSERT never runs; meanwhile `audit_logs` full-scans (no uniform index owner). **Latent, not active** (module is unreferenced).

---

## 9. Data Synchronization & Integrity

The six money/data flows and their failure points (integrations + business-logic audits, all file-cited; full mermaid in the workstream reports):

| Flow | Atomicity verdict | Failure point |
|---|---|---|
| **Booking → folio → payment → invoice → ledger** | Folio & checkout are transactional (`FOR UPDATE`, 409 on balance>0). **Refund/advance/cancel/createGuest are NOT** (§6.2 F-02). | Crash/refund-insert-after-mirror-UPDATE → `payments` has money, `bookings.advance_amount/balance` stale until next `stay.refresh`; over-refund via double-counted `received` (F-01) |
| **Restaurant order → KOT → kitchen board → bill → payment/split** | `processBillPayment` is 1 tx; split-bill M-F09 math is paise-exact. **KOT↔bill can drift** (F-14) and the banquet split legacy path has a lock gap (F-13). | Items added after KOT print don't update `kitchen_orders.items` (sync call commented out at kitchenController.js:176) → kitchen cooks original, POS bills current |
| **Banquet → invoice → ledger** | Single-row tx, paise-rebuilt snapshot (strong). **But no `accounts_transactions` write at all** (F-12) and cancel leaves money fields inconsistent (F-09). | Banquet P&L invisible to the double-entry system; cancelled-advance never refunded/credited |
| **Attendance sync → payroll** | ZK auto-sync `deleteAfter:false` (crash-safe, re-pull next run); duplicate-punch resolution solid. **Manual `deleteAfter:true` deletes device logs *before* the DB commit** (zkProtocol.js:243 + zkSyncService.js:189). | crash between delete and commit → punches lost from device and absent from DB (**High**) |
| **Night audit / dashboards** | Night-audit snapshot upsert is `DELETE`+`INSERT` on the same connection **not in a transaction** (reportsSuiteRoutes.js:858-880). Dashboards and AccountsModel use **divergent predicates** on the same tables (F-11). | Two "today's banquet income" numbers can disagree; audit snapshot can half-write |
| **Socket.io events** | 5 of 6 emitted events have matching frontend subscribers. **`room-service-waiter-assigned` is emitted (roomServiceDeliveryRoutes.js:65) but consumed NOWHERE** (backend-only, grep-confirmed). Kitchen has no socket reconnect-resync (relies on the 4s poll). | A page that misses `kitchen-order-created` mid-disconnect relies on the poll; waiter-assign is a dead emit |

**11 concrete sync-failure scenarios** (each file:line → trigger → corruption → severity) are in the integrations workstream; the top ones: (1) ZK `deleteAfter:true` pre-commit loss (High); (2) `saveOrder` double revenue (High, F-03); (3) refund/advance non-atomic mirror (Medium, F-02); (4) cancel-booking refund-after-status with `ER_NO_SUCH_TABLE` swallow (Medium); (5) banquet split-bill vs POS payment concurrency (Medium-High, F-13); (6) print restart duplicate (Low, F-18); (7) KOT↔bill drift (Medium, F-14); (8) `room-service-waiter-assigned` dead emit; (9) WhatsApp text-only retry double-send (no gateway dedupe); (10) dashboard/accounts divergence (F-11); (11) `db.promise()` audit crash (latent).

---

## 10. Business Logic & Calculation Audit

**What's genuinely correct (test-locked):** the double-entry ledger engine (`withLedgerTransaction` fault-injection-tested), paise-exact split-bill math (M-F09, off-by-≤1-paisa reject), payment idempotency (M-F10, `GET_LOCK`+dedupe keys, cleanup idempotency proven), banquet paise snapshot + no-advance-shrink refund (M-F08), transactional check-out with 409-on-balance, GST **server-recomputed everywhere** (client totals are display-only, re-validated on save), inventory GRN atomicity, and the live payroll engine's paise-cumulative rules. **The calculation core is the strongest part of this codebase.**

**Confirmed defects** (full register §19; the money-critical ones):

| ID | Sev | Defect | Evidence |
|---|---|---|---|
| F-01 | **High (Critical if live dupes found)** | **Payment-dedupe regression** — the `MAX(id)` per-bill dedupe protecting every payment-sum read path was deleted in `a1759b9` (2026-12-17). The live DB was cleaned to 0 dupe groups on 2026-10-26 (`7c330cf`; "40" = test-fixture count), so this is a **latent** bug: any dupe that exists or re-accumulates is double-counted everywhere, and the cancel-refund `received` figure over-pays. | `git show a1759b9` (verified); `bookingController.js:187-195`, `InvoiceModel.js:~299`, `folioTotals.js:278`, `reportController.js:22-27` |
| F-04 | High | **Chef-issue / waste / transfer check-then-act with no row lock** — `getInventoryStock()` is a plain `SELECT` (no `FOR UPDATE`); two concurrent issues both pass the sufficiency check → stock can go **negative**. No CHECK constraint on `inventory.stock`. | `InventoryModel.js:1871-1873` (same shape :681, :800) |
| F-05 | High | **`npm run repair:payments` / `npm run seed` point at files that don't exist** — the operator (or the F-01 cleanup) running them gets "Cannot find module." The real tool is `scripts/cleanup-payments-dupes.js`, wired to no script. | `package.json:8-11`, verified on disk |
| F-10 | High | **`processBillPayment` dead-ends partially-settled bills** — the "any completed row → 409" guard blocks POS from ever collecting the remainder after a legitimate `settlePendingBill` partial pay. | `RestaurantModel.js:1305-1316` |
| F-09 | Med | **Banquet cancel zeroes the due but not the money fields** — `advance`/`refund_amount`/`net_received`/`payment_status` left stale; retained advance neither refunded nor credited. | `banquetBookingsController.js:678` |
| F-11 | Med | **Room-charge of a not-yet-checked-in booking** — `getRoomChargeableBooking` treats `confirmed`/`reserved` as chargeable and writes a folio 'Extra Charge' + refreshes `bookings.balance_amount` for a stay not started (document as policy or restrict to `checked_in`). | `RestaurantModel.js:1546,1567-1575` |
| F-20 | Low | **Two divergent `round2`** (`accountsController.js:58` EPSILON-pre-scale, asymmetric for negatives) vs canonical `folioTotals.js`; boundary values differ by 1 paisa across screens. | verified |
| F-19 | Low | **Two payroll engines** — `SalaryModel.js:26` (hardcoded Late=90%) is dead; the live `getPayPercentages()` (Late=50%, test-locked) is the real one. Re-wiring the legacy model is a 40% under-pay trap. | verified |

**Unverifiable without a live DB:** whether `resort_management.payments` holds any dupe rows *today* (the last live cleanup `7c330cf` on 2026-10-26 left **0 groups**; a restore from a pre-cleanup dump or a manual re-entry could have reintroduced them — this determines if F-01 is actively skewing numbers or merely at-risk); negative-stock enforcement (only materializes at runtime); `settlePendingBill` on legacy-shaped `invoices` rows missing `paid_amount`/`balance`.

**Priority fixes (from the money audit, ordered):** (1) re-apply the `MAX(id)` dedupe to the 5 read paths + re-run `cleanup-payments-dupes.js` on the live DB + add a regression test; (2) fix the `repair:payments`/`seed` script entries; (3) `processBillPayment` reject only when `SUM(paid) ≥ total`; (4) `SELECT … FOR UPDATE` before the chef-issue/waste/transfer sufficiency check; (5) restrict or document room-charge to `checked_in`; (6) recompute banquet-cancel money fields; (7) unify on `folioTotals.round2` and delete/mark-dead the legacy `SalaryModel`/`ChartOfAccountsModel.seed()`.

---

## 11. Third-Party Integration Audit

| Integration | Status | Evidence | Failure / retry / idempotency | Security notes |
|---|---|---|---|---|
| **WhatsApp (WASachiva gateway)** | **Complete, deliberately degraded-by-design** | `whatsappService.js` (1,068 lines) + 3 controllers | Outbound Bearer API only — "sent" means *accepted*, no delivery-receipt polling. 10s timeout; HAG-13 circuit breaker (60s open, probe re-arm); admin-notice throttle 1/hour; `WHATSAPP_OUTBOUND_DISABLED` guard. **No gateway rate limit, no per-number dedupe** — "retry text-only" can double-send (F-28). Booking confirmations fire via `setImmediate` after each create (bookingController.js:811-815) — a re-POST re-sends | Key now lives in a readable DB table (`app_settings`), not just `.env` |
| **ZKTime/ESSL attendance** | **Complete with one data-loss window** | `zkProtocol.js`, `zkSyncService.js`, `zkAutoSync.js`, `zkLogParser.js`, `AttendanceMachinesModel.js` | 60s heartbeat, 15-min interval/4h window, PID-lock-file with stale-lock takeover (Windows-aware `kill(pid,0)` EACCES/ESRCH); per-machine error containment; `deleteAfter:false` on auto path (crash-safe re-pull); duplicate-punch resolution (earlier-in/later-out, <60s single-touch). **Manual `POST /zk/machines/:id/sync?deleteAfter=true` deletes device logs at zkProtocol.js:243 *before* the DB commit at zkSyncService.js:189** — crash between the two loses punches (**High**) | `machine_password` stored plaintext in DB (default `00000000`); TCP protocol unencrypted on LAN — acceptable single-LAN, documented |
| **Razorpay** | **NOT IMPLEMENTED — dead config (confirmed)** | `razorpay` appears **zero times** in backend src; no SDK in package.json; `.env` carries `rzp_*` keys + webhook secret | No order creation, signature verification, or webhook. Payments are counter-captured manually. **README's "Razorpay keys" prerequisite overstates capability** | Live-looking test keys sit on the local disk (`.env`, gitignored — good); rotate if the PC is shared |
| **Google OAuth** | **Stub** | `GOOGLE_CLIENT_ID/SECRET` empty in `.env`; zero code paths | Not implemented; login is local JWT only | — |
| **Print pipeline (pdf-to-printer)** | **Complete; Windows-only by design** | `PrintQueue.js` (DB-backed, 2s poll, priority, 3 retries), 4 print services, `printerAvailability.js` (60s cache, skip-no-retry) | `flushPendingJobs()` re-queues `processing`→`queued` at boot → **in-flight jobs can re-print after a crash (duplicates, not losses)**; printer-absent → KOT skipped with one rate-limited admin notice; queue survives restarts | Kitchen printer expected as a Windows print-share (`\\client-pc\kitchen`) |
| **PDF generation** | **Both paths (confirmed)** | Backend pdfkit (`invoicePdfService`, `banquetInvoicePdfService`, `restaurantInvoicePdfService`, thermal) + frontend html2canvas/jsPDF download | Backend PDFs are what the WhatsApp gateway fetches via `PUBLIC_BASE_URL` (**ngrok dependency** for document delivery); frontend path is download-only | **`/uploads` is an unauthenticated static mount (app.js:106) — anyone who guesses a generated PDF filename can read an invoice** (F-08) |

**Socket.io:** 5 of 6 emitted events have frontend subscribers; **`room-service-waiter-assigned` is emitted but consumed nowhere** (roomServiceDeliveryRoutes.js:65). No auth on socket connections — boards are visible to any connected client; acceptable for the single-LAN model, a risk if the proxy port is ever exposed.

---

## 12. Security Assessment

**Strong (verified):**
- **Per-request DB-backed RBAC** with `session_version` revocation (authMiddleware.js:59-77) — role/permission changes take effect on the next request, not at token expiry. `session_version` mismatch → forced re-login.
- **Production boot guardrails**: `JWT_SECRET` < 32 chars → hard failure (index.js:24-27); empty users table requires `BOOTSTRAP_ADMIN_*` vars with 16-72 char password bounds (app.js:197-212); backend binds loopback in production (HOST=127.0.0.1 in ecosystem.config.js).
- **JWT auto-provisioning** (`HAG-22`): empty secret → 48-byte random, persisted to `.env`, with a loud "change it before going live" log; test mode throws instead (security.js:108-190).
- **CORS**: production default-deny (no origins → nothing); dev allows localhost/LAN only; `CORS_ALLOW_LOCAL` explicit opt-in (security.js:19-56, cors-contract.test.js locks the contract).
- **Rate limiting**: auth 10/15min, token 120/15min, both with test/local exemptions (documented; local LAN exemption is a deliberate tradeoff for the single-PC model).
- **File upload**: multer 10MB cap + MIME allowlist (image/pdf only) (utils/upload.js:22-42).
- **Audit log**: sensitive keys masked, 8 KB cap (auditLogger.js:5-45).
- **No secrets in tracked files** — `.env` untracked + gitignored; only `.env.example` tracked. The 500 MB `resort_backup_*.sql` and `data-reset-backup/` are gitignored (confirmed via `git ls-files`).
- **No `dangerouslySetInnerHTML`**; `innerHTML` confined to print utils behind `escapeHtml`; KOT toast interpolates only a hardcoded SVG constant (printKOT.js:270-280, verified safe).

**Classified findings:**

| Sev | Finding | Evidence / detail |
|---|---|---|
| **High** | **F-08 — unauthenticated `/uploads` static mount** serves generated invoice PDFs + guest document uploads; WASachiva's public-URL fetch (`PUBLIC_BASE_URL`) requires it to be public *to the gateway*, but the mount is open to **anyone** who knows a filename (uploads use `Date.now()+rand` suffixes — hard to guess but enumerable patterns). Guest documents (ID uploads) ride the same mount. | app.js:106 |
| **High** | **BUG-36 — ZK manual sync (`deleteAfter=true`) deletes device punches *before* the DB commit** — operational data loss, not attacker-driven | zkProtocol.js:243 |
| **Medium** | **BUG-42 — JWT in localStorage**: any XSS exfiltrates the session. No rotation; revocation only surfaces on next 401. No `dangerouslySetInnerHTML`/`innerHTML`-without-escape exists today, so XSS surface is currently narrow — but `BookingFlow.jsx`'s second axios client (BUG-38) also weakens the 401-clear path on its own calls. | Login.jsx:149 |
| **Medium** | **Ghost `username` key** silently corrupts audit attribution (F-29) — audit log rows for many operations carry `loggedBy="Staff"`/empty | 8 files |
| **Medium** | **Socket boards unauthenticated** — any LAN client can subscribe and see live kitchen/waiter/housekeeping data; fine for a hotel LAN, must be re-evaluated if port 4173/5002 ever leaves the LAN | app.js:57-67 |
| **Medium** | **ZKTime device password plaintext in DB** (default `00000000`); ZK protocol unencrypted | `zk_attendance_machines.machine_password` |
| **Low** | `express-rate-limit` covers auth+token only — no global API limiter; a mis-scoped bug or script on a hotel PC could DoS the API (single-box, low exposure) | security.js:208-239 |
| **Low** | `.env` on the dev box contains a **live ngrok URL** (`VITE_PUBLIC_BASE_URL`) — if used in production, every generated invoice PDF (F-08) is publicly reachable through that ngrok tunnel; remove/review before go-live | frontend `.env` (untracked) |
| **Info** | `TRUST_LOCAL_PROXY=1` (ecosystem config) + loopback-only production bind is the intended posture; confirm the hotel's firewall doesn't publish 4173/5002 beyond the LAN | — |

**Secrets hygiene verdict: good.** No committed credentials; auto-provisioned JWT with loud warning; bootstrap-admin password bounds; example files are clean placeholders.

---

## 13. Infrastructure & Deployment Audit

**Model: one hotel PC runs the whole system** (XAMPP MariaDB + PM2 + Node). There is **no cloud tier, no staging environment, and no CI** (§14). This is a deliberate "zero-config hotel box" design (HAG-22) and works — but every operational safety net below lives or dies on one machine and one operator.

| Aspect | Actual | Assessment |
|---|---|---|
| Frontend hosting | `frontend-static-server.js` (zero-dependency Node static + `/api`+`/socket.io` proxy) on `0.0.0.0:4173` via PM2 | **Solid** — pure Node, single-port same-origin, LAN-reachable. No auth on the proxy itself (relies on the API's JWT; unauthenticated static HTML is harmless SPA shell) |
| Backend hosting | PM2 fork mode, `127.0.0.1:5002`, `TRUST_LOCAL_PROXY=1`, `max_restarts=10`, `kill_timeout=5000`, Windows-hidden | **Solid** — restart loop + loopback bind. No external health-check consumer (no cloud) — PM2 `pm2 monit` is the only monitor |
| DB hosting | XAMPP MariaDB on the same box | **Single point of failure** — backup, app, DB, uploads, and logs all on one disk |
| Logging | `logs/*.out.log` / `*.err.log` + app JSON slow-request/error logger (prod) | No log rotation/retention on PM2 files; `performance` logger is a good signal source but un-aggregated |
| Monitoring | None external. `GET /api/health?ready=1` DB-readiness probe exists (app.js:159-177) | No uptime monitoring, no alerting; a dead PM2 app is discovered by humans |
| Backup | In-app scheduler **disabled by default** + `/tmp` + no retention + untested restore (§8.6) | **Weakest link** — see F-06 |
| Environment variables | All documented in README env table; `dynamicSettings` gives in-app override for printer/WhatsApp/ZK/public-URL only; **DB creds, JWT_SECRET, CORS, ports are deliberately host-fixed** | **Good boundary** — the in-app configurability is scoped to non-security connectors |
| Dev/staging/prod | Dev = Vite 5173 + nodemon; "prod" = PM2 kit on the hotel PC; **no staging** | Upgrades are clone-and-run on a live box (the "build floors drop→initialize→boot" flow in memory); no rollback mechanism beyond `pm2 restart` + DB dumps |
| Scaling | Horizontal: **not supported by design** (single PC, LAN, print shares, ZK device). Vertical: pool `DB_CONNECTION_LIMIT=50` default, Node event loop | Correct for the product's market (single resort); a multi-property deployment would need a real rethink, not tuning |
| Deployment process | `start.bat`/`start.sh` one-command (install deps → build → PM2); `npm run init`/`seed`/`reset` tools; `git pull` + restart on updates | The "git pull + restart on a live DB" flow is the biggest operational risk: **no pre-deploy backup hook, no migration-forward-only enforcement at deploy time** (schema-v4.sql is additive — good; but operator mistakes on `reset` are catastrophic without enabled backups) |

**Infrastructure bottlenecks / failure modes (ranked):**
1. **Single disk, single box**: DB + app + uploads + logs + `/tmp` backups co-located; a disk failure loses everything at once (backups included). **P1: off-box backup copy** (even a second internal drive or LAN SMB share).
2. **Restores are untested** (§8.6) — the failure mode that matters most (data loss) has no rehearsed recovery.
3. **PM2 restart-loop edge**: `max_restarts=10` then stops — a flapping app goes dark with no alert; a human must catch it.
4. **`/tmp` on Windows XAMPP boxes** is not guaranteed to be large/cleared consistently; default `dest_dir=/tmp/mbr-backups` on Windows resolves to `C:\tmp` (created ad hoc) — verify the hotel's actual path and free space.
5. **No log rotation** on PM2 `out/error` files — months of operation fills the disk; a full disk is the same total-loss event as #1.
6. **`vite npm:rolldown-vite@7.2.5` override** (frontend package.json) pins a non-standard Vite fork across both `devDependencies` and `overrides` — build reproducibility depends on that package staying published; acceptable but should be noted in release notes.

---

## 14. GitHub & CI/CD Audit

- **Repository**: `github.com/sachiva-agents/MBR` (reachable, in sync at head `04f1337`). 972 tracked files, 322 commits, single primary author ("Zack-Knight"/"Zack-knight"), **2026-10-16 → 2026-12-21 (~2.5 months, 48 commits in the last 21 days)** — intensive, audit-driven development.
- **Branching strategy**: `main` is the only release branch; `origin/main` + `origin/hag34` remote; **5 local agent worktrees/branches** (`agent/worker-hag*`, `gate/hag55-*`, `mbr`) from a multi-agent workflow (the "HAG-" audit-gate culture). Effectively **linear main + ephemeral agent branches**, with worktrees checked out on another machine (`C:/Users/ADMIN/HarnessAgents/...`).
- **Pull requests / code review: none.** Everything merges to `main` directly; "review" happens as **agent audit gates** — the `reports/HAG-*.md` fix/verify waves (HAG-25/26/27/29/30/31/32/33/34/35/36/37/38/39/41/42/43/46/47/48/51/52/53/54, ROUND2/3/4-QA, SCENARIO-SWEEP) are a de-facto review record. It's a real and unusually thorough substitute, but it is **not enforced** — a human can (and did, see F-01's `a1759b9`) regress a verified fix in a bulk "add reports" commit without a gate catching it.
- **CI: none** (no `.github/`, no pipelines anywhere). The only "gate" is `run-tests.sh` — manual, requires a live backend on 5002 + MySQL on 3306, runs the 4 wired backend suites + frontend jest + playwright e2e. **A fresh clone cannot execute any gate without first bootstrapping MariaDB + the backend** (the app auto-creates scratch DBs — documented, but that bootstrap is a manual prerequisite).
- **Release process**: `git pull` + `npm start` (or `start.bat`) on the hotel PC; rollback = `git checkout <prev>` + restart. **No pre-deploy backup hook, no changelog, no migration gate** (schema-v4.sql is additive-only, which is the one guardrail).
- **Verdict:** controlled development *in practice*, uncontrolled *in policy*. The highest-leverage infra fix is a small CI that runs the live-DB-agnostic suites (jest units, zk-protocol, pay-rules, frontend jest, frontend-contract static parser) on every push, plus a scheduled full `run-tests.sh` job on a scratch-DB runner.

---

## 15. Testing & QA Audit

**Inventory (verified): backend ~40 files / ~7,570 lines; frontend ~30 suites. No coverage % is meaningful — assert what they prove instead.**

### Backend
- **Wired into `npm test` (4 suites, live backend+DB on :5002, admin `admin@resort.com/password`):**
  | Suite | Kind | What it proves |
  |---|---|---|
  | `api-routes.test.js` (399L) | read-only smoke | auto-extracts every route from `src/routes/*` + mount map, probes with a missing id; 405/5xx = fail |
  | `lifecycle.test.js` (1,605L) | integration | per-module create→read→update→delete round-trips with value asserts + cleanup |
  | `write-probe.test.js` (586L) | integration | realistic writes, read-back proof |
  | `scenarios.test.js` (1,730L) | regression | 12 scripted journeys S1–S12: double-booking guard, payment/refund invariants, checkout releases room, occupancy scoping, **cancelled stays drop out of income (S11/S12)**; multi-role logins |
- **Jest (`npm run test:jest`, NOT in `npm test`):** `pay-rules` (mocked DB, pure), `cors-contract` (pure), `month-boundary` (real MySQL, mounts routes directly — `src/app.js` fails jest's babel transform due to the **duplicate `inferModule` in `auditLogger.js`**, a known documented defect).
- **Named `.test.js` but plain-node with `process.exit` — NOT jest, NOT wired:** `zk-protocol`, `token-create-regression`, `restaurant-payment-enum` (HAG-6), `reports-suite` (HAG-66, all 33 endpoints JSON+CSV), `payment-dedupe-cleanup` (proves the cleanup is idempotent: 38 dupes out, 0 on re-run).
- **Orphaned `.cjs` ad-hoc suites (most need a disposable `mbr_booking_<n>` scratch DB):** `backend-calculations` (money asserts), `parallel-writes` (12 concurrent), `finance-review` (GST net_payable=6999.5), `accounts-rollback` / `accounts-ledger-loss` (HAG-54 D1 fault-injection), `additional/extended/operations/delivery-flow`, `stay-check`, `role-gates`, `staff-access`, `workflow-checks`, `trace-writes`, `verify-api`, `api-reads`, `migration-check`, `restore-check`, `production-startup`, `device-contract` (ZK device via mocked `spawn` — no real device), `historical-check` (offline dump parser), **`ledger-readonly.cjs` — the documented production reconciliation check** (exit codes 0/1/2/3, in README).

### Frontend
- **Jest (13 `*.test.js`, pure — no live backend):** `resort-qa`, `restaurant-banquet`, `report-csv` (CSV-injection safety), `paymentSummary`, `header-menu-containment`, `banquet-utils`, `room-catalog-ids`, `room-categories`, `frontend-services`/`restaurant-service`/`payment-board`/`api` (mocked axios, seed fixture) — the frontend's **strongest** layer.
- **Playwright (9 `*.spec.js`, full stack + seeded logins):** `accounts.smoke`, `hotel-bookings.smoke` (527L, real booking flow + API probes), `staff-smoke`, `booking-history.performance` (timing assertions — flaky-looking), `dead-buttons-audit` (40+ pages, 10-min timeout, data-sensitive), `ui-compatibility` (1440/1024/390 viewports), `specialized-operations`, `advanced-modern`, `hag54-inventory-verify`.
- **Orphaned `.mjs` headless-chromium scripts** (`banquet-flow`, `dashboard-layout/roles`, `header-reports`, `role-layout`, `restaurant-flow`, `folio-guest-regression`, `stay-browser`, `debug-accounts/bank/profit`): manual `node tests/x.mjs`; several inject `token:"fixture"` so they test UI only, not auth; **`playwright.config.js` hardcodes a Mac Chromium path** — every e2e run on this Windows box requires `PLAYWRIGHT_CHROMIUM_PATH` (matches the standing headless-chromium smoke setup).

### Coverage gaps (priority order)
1. **No CI** — every gate is manual and DB-gated (§14).
2. **High-value money/regression suites are orphaned**: `finance-review`, `accounts-ledger-loss`, `parallel-writes`, `payment-dedupe-cleanup`, `month-boundary`, `bill-date-filter`, `reports-suite`, `restaurant-payment-enum`, `zk-protocol`, `token-create-regression` — **none in `npm test`/`test:jest`/`run-tests.sh`**. The `.cjs` ones additionally need a disposable `mbr_booking_*` DB. **This is the gap that let F-01 land: the dedupe-regression had a test (`payment-dedupe-cleanup`) that was simply not in the pipeline.**
3. **`npm run test:jest` is broken as written** — `testMatch: **/*.test.js` in `test/` would sweep the plain-node `process.exit` scripts (and `api-routes.test.js`) under jest. Needs `testPathIgnorePatterns` or a separate runner.
4. **No e2e for**: KOT kitchen flow, housekeeping writes, payroll beyond read-only, print, backup, ZK (device contract exists without a device — good).
5. **Thinnest module: HR/Assignments** — no unit, no smoke; covered only incidentally by `workflow-checks` and `dead-buttons`.

**Prioritized test plan (from the audit brief):** (a) wire the orphaned money suites into `npm test` with a disposable-scratch-DB bootstrap (auto-create `mbr_booking_<n>`, as the app already does); (b) add a regression test asserting "a bill with N identical completed rows counts once" across `paymentsJoin`, `getCustomerInvoice`, `getAdvancePaid`, `daywise`, petty-cash, and the cancel-refund `received` figure (guards F-01 forever); (c) concurrency suite: parallel `updateAdvance`/`saveOrder`/`createSplitBill` against one bill asserting single posting; (d) failed-API recovery: kill the API mid-folio-entry and assert no orphan (exercises F-02); (e) restore drill: nightly `ledger-readonly.cjs` + a `CHECKSUM TABLE` against the latest dump.

---

## 16. UI/UX Audit

**Screen-by-screen (evidence-based; no redesigns recommended — this is a dense operator tool and reads consistently):**

| Area | Strengths | Issues |
|---|---|---|
| **Hotel** (`BookingFlow.jsx`, 7,482L god-component) | One unified booking experience that *replaced* the 12-step wizard (the right call); shared A4 invoice document for print+download | No shared form-validation layer (hand-rolled `validateForm()` at :3348); loading states are bare text ("Loading occupancy…"); the second axios client (F-23) is an operational liability in the highest-traffic screen |
| **Restaurant / POS** | Polished, mobile-first Tailwind; table/token board; live kitchen board | Optimistic invoice state can desync from the token board (documented in comments, Payment.jsx:1120-1145); **Hinglish user-facing string leaked at Accounts.jsx:1729** ("collected GST aur payable…") |
| **Banquet** | 4,587L single-page stepper wizard; WhatsApp invoice modals | **Zero loading/error state** (failures surface only via toasts); GST defaults to hardcoded 5% when blank (banquetUtils.js:164 — display-only, server re-validates, but the fallback should come from a setting) |
| **Accounts** | Densest screen (4,377L, 10+ parallel fetches in `refreshAccountsData`); reconciliation + GST + petty-cash | `window.confirm` for destructive deletes (Accounts.jsx:1056) — inconsistent with modal confirmations elsewhere; custom per-page toast (F-31) |
| **Reports** | **Cleanest structure in the app**: `ReportCharts/ReportFilters/ReportTable/ReportTypeSelector` + `reportCsv.js`; recharts; CSV export | The 33-key suite is a single 1,652-line route file (backend §6) — the UI is fine, the backend isn't |
| **Dashboards** | `RoleDashboardShell` refactor pays off — 8 of 9 role dashboards share it | `Dashboard.jsx` (admin, 2,041L) is bespoke (duplicates shell markup by design); dashboard notifications live in per-email localStorage (F-30); `Kitchen.jsx` 4s poll + a 1s ticker; admin `Dashboard.jsx` runs a *third* 60s cleaning-sync loop on top of the 30s refresh |
| **Kitchen / Waiter** | Live KOT board, waiter delivery queue (socket-primary, REST-fallback) | `WaiterDeliveryQueue` mixes two sources of truth (socket + 5s poll); `Kitchen.jsx` has no socket reconnect-resync (relies on the 4s poll) |
| **Housekeeping / Inventory / Payroll / ZK** | Functional, role-gated | No dedicated hk-write or payroll e2e (test gap §15); 4 icon libraries + antd nominally present = visual-system noise (F-34) |
| **Mobile** | `ui-compatibility.spec.js` asserts 1440/1024/390 across routes; `index.css` has explicit `@media` grid rules | Responsive is *tested* but the god-components (Banquet 4.5k, Accounts 4.4k) are desktop-first in practice at 390px |

**Practical recommendations (no redesigns):** (1) add loading skeletons to Banquet/Hotel/Kitchen/Waiter; (2) adopt `react-toastify` app-wide, delete the 13 hand-rolled toasts (F-31); (3) source the banquet GST fallback from settings, not a literal (F-28); (4) replace `window.confirm` with the existing modal-confirm pattern; (5) consolidate icon libraries (pick react-icons, strip fa/lucide/antd remnants); (6) fix the `username` ghost key (F-29) so `loggedBy` is real.

---

## 17. Module-wise Functional Audit

**Method:** all 35 backend route modules (484 literal endpoint registrations; 568 reachable after alias mounts — measured, §7) × all 330 frontend API paths cross-matched, plus `src/App.jsx` route table × `src/pages/`. Status scale: 1 fully implemented & wired · 2 implemented, needs fixing · 3 partial · 4 UI-only/backend-missing · 5 not implemented · 6 cannot verify.

| Module | BE routes (mounted) | FE pages/routes | UI↔BE gaps | Status |
|---|---|---|---|---|
| **Hotel / Front Desk** | bookingRoutes (deepest coverage) | `pages/Hotel.jsx` + BookingFlow, `/hotel/*`, `/stayover`, `/payment-desk`, `/invoice/:id` | none | **1** (but F-02 money-flow non-transactionality = P0) |
| **Restaurant POS / KOT** | restaurantRoutes, tokenRoutes, kitchenRoutes, chefRoutes | RestaurantPOS, LiveBoard, Kitchen, Chef | none | **2** (F-03, F-13, F-14, F-15, F-18) |
| **Banquet** | banquetRoutes + v4 schema shim (`:42-53`) | `Banquet.jsx` (4,587L), `/banquet` | none | **2** (F-09, F-12 — no ledger write) |
| **Accounts / double-entry** | accountsRoutes (~40), M-F waves | Accounts (4,377L), BankReconciliation, GST | none | **2** (strongest money module; F-01 regression lives on its read paths) |
| **Inventory** | inventory* (16+13 tx sites), masters, recipes | 10+ `Inventory*Page` via `InventoryHubPage` | none; **5,067L InventoryDashboard is unreachable** (dead) | **1** (F-04 chef-issue race; no unit test of inventory math) |
| **Housekeeping** | housekeepingRoutes (complete) | Housekeeping modals, `/housekeeping*` | none | **1** (writes untested) |
| **Payroll / Attendance / ZK** | payrollRoutes, salaryRoutes, attendanceRoutes, zkRoutes | Payroll, SalaryManagement, Attendance, MyAttendance, ZkAttendance | none (ZK hardware optional; device contract tested w/o device) | **1** (BUG-36 manual-sync data-loss; F-19 two-payroll-engine trap) |
| **HR / Assignments** | assignmentRoute | Assignments, assignmentnotification | none | **1** (thinnest test coverage) |
| **Reports / Audit / Night-audit** | 3 report files + auditLogRoutes + backupRoutes | Reports + reports/* + AuditLogs + BackupSettings | `/api/report/*` dead alias, no UI | **1** (F-05 backup off by default) |
| **Print** | printRoutes + services | PrintManagement `/print` | none | **1** (F-18 restart-duplicate, Windows-only) |
| **Notifications / WhatsApp** | notificationRoutes + 3 WhatsApp controllers | WaiterNotifications, housekeeper, chef, dashboard notifications | none | **2** (F-28 no dedupe; F-08 PDF public URL) |
| **Role dashboards** | dashboardRoutes | 10 dashboards incl. RoleDashboardShell | none | **1** (F-11 divergent income predicates) |

**UI-without-backend: none found.** Backend-without-UI: only the dead `/api/report` alias and the 0-byte `aiterController.js` / `hatsappInvoiceController.js` files (the live one is `whatsappInvoiceController.js`; `hatsappInvoiceController.js` is a 0-byte stray — verified on disk). **README overstates Razorpay (F-24) and Google OAuth (F-25); both are unimplemented.** 0 `TODO/FIXME/HACK` markers across both trees (the codebase uses inline HAX/HAG defect-note comments instead — the closest "known-defect" markers are the duplicate `inferModule` in `auditLogger.js`, the banquet schema shim, and the Mac Chromium path in `playwright.config.js`).

---

## 18. Performance & Scalability Audit

Assessed against the **single-PC deployment model** (§13) — horizontal scale-out is not a design goal and no recommendation to microservices is warranted.

| Area | Finding | Evidence |
|---|---|---|
| **API response times** | Instrumented: slow-request JSON logger in prod (1,500 ms threshold) + `booking-history.performance.spec.js` timing assertions (flaky-looking). No p95/p99 capture; no APM. | app.js:85-104 |
| **DB query performance** | **Pool `DB_CONNECTION_LIMIT=50`** default (db.js:12) — ample for a single box. Confirmed index gaps on the highest-churn tables (§8.4) — `audit_logs`/`accounts_transactions` full-scan risk, `kitchen_orders.kot_no` unindexed. `DATE(created_at)` / `DATE(date)` function-wrapped predicates can't use indexes. | §8.4 |
| **Frontend loading** | 21.5k lines across the top-4 god-components (BookingFlow 7,482 / InventoryDashboard 5,067 / Banquet 4,587 / Accounts 4,377) — bundle + parse cost on hotel LAN devices (phones). Accounts runs 10+ parallel fetches on load. No code-splitting evidence beyond route lazy (verify). Dead 15k lines (F-27) inflate build time and review surface. | §5 |
| **Concurrency** | Money paths: `GET_LOCK` cross-worker dedupe (M-F10) is correct; but `saveOrder`/`updateAdvance`/`createSplitBill` have no lock (F-03/F-02/F-13) — a burst of POS/settle on one bill will race. `parallel-writes.cjs` (12 concurrent) exists but is **orphaned** (§15). | §6 |
| **Large data / reports** | 33-report suite computes ad-hoc aggregations per request with no cache; `reportsSuiteRoutes` builds SQL inline — repeated runs on a big `payments`/`accounts_transactions` table will be the slowest endpoints at scale. No materialization/caching. | §7 |
| **Caching** | `printerAvailability` 60s cache; dashboard 30s poll. **No HTTP/DB result caching** — every dashboard view re-aggregates. | §5 |
| **Background processing** | 4 in-process loops: print queue (2s), backup scheduler (60s), ZK auto-sync (15min), `dynamicSettings` refresh. All single-process, `unref()`-ed timers — correct for PM2 fork mode; a cluster mode would need the PID-lock file (already present for ZK). | index.js |
| **DB scaling** | Single schema, no read replicas (unnecessary at this scale); the realistic ceiling is the ~50-connection pool + the index gaps, not row count. | §8 |
| **Infrastructure bottlenecks** | Disk (single box, §13), `/tmp` backup path on Windows, unrotated PM2 logs — the top-3 operational ceilings, not code ceilings. | §13 |

**Verdict:** the architecture comfortably supports a **single mid-size resort** at the intended scale (hundreds of bookings/day, POS bursts, 33-report on-demand). It will **not** gracefully absorb: (a) multi-property, (b) sustained report hammering without caching, (c) concurrent POS/settle on the same bill without the lock fixes in P0/P1 (§23). **No technology migration is recommended** — index the §8.4 gaps, cache the top 3-4 reports, and the code ceiling is far above the operational ceiling.

---

## 19. Confirmed Bugs & Technical Issues (Issue Register)

Classification: **Critical** = financial loss / data corruption / major operational failure · **High** = major functional / integration / reliability · **Medium** = performance / maintainability / usability · **Low** = minor. **Effort** in developer-days (dev + test). "Confirmed" = verified in source this audit; "Suspected" = needs runtime evidence.

| ID | Module | Issue (confirmed / suspected) | Technical evidence (file:line) | Business impact | Sev | Fix | Effort |
|---|---|---|---|---|---|---|---|
| **BUG-01** | Hotel/Accounts | **[High, CONFIRMED (latent)]** Payment-dedupe regression — per-bill `MAX(id)` dedupe deleted in `a1759b9`; the deletion is proven in git, but the live DB was cleaned to **0 dupe groups** on 2026-10-26 (`7c330cf`; the "40" is the test-fixture count). All 5 read paths double-count *any* dupe that exists or re-accumulates; cancel-refund can over-pay. **Re-rate to Critical only if the live-DB check finds dupes.** | bookingController.js:187-195, InvoiceModel.js:~299, folioTotals.js:278, reportController.js:22-27, accountsController petty-cash | Overstated income/reports + refund over-pay — **only when dupes are present (restore, manual re-entry, rollback)** | **High** | Re-apply dedupe to 5 paths + live-DB dupe check + regression test | 1.5 |
| **BUG-02** | Hotel | **[Critical, CONFIRMED]** Non-transactional money flows: refund/advance/cancel/check-in/createGuest issue multiple auto-commits, no lock/idempotency | bookingController.js:2290 (FOR UPDATE w/o BEGIN), :2348, :2560, :670, :2510 | Orphaned/double money; inconsistent booking balances; crash corruption | **Critical** | Wrap in `withLedgerTransaction`-style tx + `FOR UPDATE` + idempotency keys | 2.5 |
| **BUG-03** | Kitchen | **[High, CONFIRMED]** `saveOrder` double-posts revenue on retry: amount is server-recomputed from `kitchen_orders.items` (correct), but no transaction/lock/re-save guard → retried or double-clicked save posts a second `accounts_transactions` Income row | kitchenController.js:271-305 | Double-counted restaurant revenue | **High** | Single tx + re-save guard (status must be 'Saved'-only-once) + idempotency key | 1 |
| **BUG-04** | Inventory | **[High, CONFIRMED]** Chef-issue/waste/transfer check-then-act with no `FOR UPDATE` → negative stock race | InventoryModel.js:1871-1873, :681, :800 | Negative stock, ledger drift | **High** | `SELECT … FOR UPDATE` before sufficiency check | 0.5 |
| **BUG-05** | Tooling | **[High, CONFIRMED]** `npm run repair:payments`/`seed` point at nonexistent files | package.json:8-11 | Operator can't run the one tool that fixes BUG-01 | **High** | Point to `scripts/cleanup-payments-dupes.js` / real seed-runner | 0.25 |
| **BUG-06** | Backup | **[High, CONFIRMED]** Backup off by default; no retention; no off-site; untested restore; same-disk | backupScheduler.js, backupController.js:213 | Total data loss on disk failure with no reliable recovery | **High** | Default-on, retention, off-box copy, restore drill (P1 infra) | 2 |
| **BUG-07** | Banquet | **[High, CONFIRMED]** Cancel zeroes due but leaves advance/refund/net_received/payment_status stale; no auto-refund | banquetBookingsController.js:678 | Money fields inconsistent after cancel | **High** | Recompute all money fields in the cancel UPDATE (mirror refund path) | 0.5 |
| **BUG-08** | Print/Security | **[High, CONFIRMED]** Unauthenticated `/uploads` static mount — generated invoice/guest PDFs readable by filename guess | app.js:106 | Guest data / invoice exposure on the LAN & via ngrok | **High** | Serve uploads behind a short-lived signed URL or auth route | 1 |
| **BUG-09** | POS | **[High, CONFIRMED]** `processBillPayment` dead-ends partial settles (409 when any completed row exists) | RestaurantModel.js:1305-1316 | POS can't collect the remainder after a partial settle | **High** | Reject only when `SUM(paid) ≥ total` | 0.5 |
| **BUG-10** | ZK | **[High, CONFIRMED]** Manual sync `deleteAfter=true` deletes device punches pre-commit → data-loss window | zkProtocol.js:243, zkController.js:296 | Attendance punches lost on crash | **High** | Commit-then-delete, or auto-path-only | 0.5 |
| **BUG-11** | POS | **[Med, shape-confirmed / trigger-suspected]** Banquet split-bill vs POS payment lock gap | restaurantController.js:1509-1590 | Split money recorded twice under concurrency | **Med** | Extend `lockBillVisit` to the split path | 0.5 |
| **BUG-12** | Kitchen | **[Med, CONFIRMED]** KOT↔bill drift: items added after print don't update `kitchen_orders` | kitchenController.js:176 (sync commented out) | Kitchen cooks stale KOT, POS bills current | **Med** | Re-emit/re-sync on item add | 0.5 |
| **BUG-13** | Hotel | **[Med, CONFIRMED]** Room-charge of not-yet-checked-in booking writes folio + balance | RestaurantModel.js:1546,1567-1575 | Folio for a stay not started | **Med** | Restrict to `checked_in` or document policy | 0.25 |
| **BUG-14** | Dashboard | **[Med, shape-confirmed / magnitude-suspected]** Divergent income predicates vs AccountsModel (banquet `total_amount` vs `grand_total`; cancelled-stay treatment) | dashboardController.js vs AccountsModel.js:534-539 | Two disagreeing "today's income" | **Med** | Centralize income predicates in one query module | 1 |
| **BUG-15** | Schema | **[Med, CONFIRMED]** First-writer-wins table shape (`bills`/`kitchen_orders`/`invoices`/`audit_logs`/`app_settings` 3-4 DDLs each) | schema-v4.sql vs models (multiple) | Runtime 500s / truncation on losing-shape installs | **Med** | Single DDL owner (fold into schema-v4.sql), delete losers | 3 |
| **BUG-16** | Schema | **[Med, CONFIRMED]** 101 of 120 app-level `CREATE TABLE` blocks omit `ENGINE=` → inherit server collation (`utf8mb4_general_ci`) → CAST+COLLATE join hacks | app DDL (kitchen.js:12, AccountsModel:165, …) | Mixed collation, forced CAST joins | **Med** | Add `ENGINE=…COLLATE=utf8mb4_unicode_ci` to all app DDL | 1 |
| **BUG-17** | Schema | **[Med, CONFIRMED]** Money tables have no FKs (`payments`, `accounts_transactions`, `bills`) → orphan-prone | schema-v4.sql:812-833, AccountsModel.js:165 | Orphaned money on delete | **Med** | App delete-guards or FKs | 1.5 |
| **BUG-18** | Frontend | **[High, CONFIRMED]** `BookingFlow.jsx` second divergent axios client; omits `X-Audit-User-Email` → audit rows unattributed | BookingFlow.jsx:52,59-83,151 | Broken audit trail on upload/document calls | **High** | Delete the second client; reuse `src/api.js` | 0.5 |
| **BUG-19** | Frontend | **[High, CONFIRMED]** ~15k lines committed dead code (retired wizard, unreachable Inventory chain, orphans, dead CSS, assets.zip, routes.json) | §5.2, verified | Inflated review/attack surface | **High** | Delete in a dedicated sweep (guard: verify zero importers) | 2 |
| **BUG-20** | Frontend | **[Med, CONFIRMED]** Ghost `username` localStorage key read by 8 files, never written → `loggedBy` wrong | BookingFlow.jsx:1467, Payment.jsx:197, … | Corrupt audit attribution | **Med** | Remove reads / set the key at login | 0.25 |
| **BUG-21** | Ledger | **[Med, CONFIRMED]** Banquet money never written to `accounts_transactions` | banquet controllers (grep: none) | Double-entry system omits banquet P&L | **Med** | Decision: document single-table source or post banquet legs | 2 |
| **BUG-22** | Money | **[Low, CONFIRMED]** Divergent `round2` (EPSILON-asymmetric) vs canonical paise | accountsController.js:58 vs folioTotals.js | 1-paisa drift across screens | **Low** | Unify on `folioTotals.round2` | 0.25 |
| **BUG-23** | Payroll | **[Low, CONFIRMED]** Dead legacy `SalaryModel` (Late=90%) re-wiring trap | SalaryModel.js:26 | Wrong pay if re-wired | **Low** | Delete / `@deprecated` | 0.1 |
| **BUG-24** | Read-only | **[Med, CONFIRMED]** `AccountsModel` legacy dedupe `desc\|amount\|date` would collapse legitimate dupes — **dead code (no live route)** | AccountsModel.js:332 | None today; trap | **Med** | Delete / mark deprecated | 0.1 |
| **BUG-25** | Ledger | **[Med, shape-confirmed]** `db.promise()` crash on the dead `AuditLogModel`/`MenuRecipeModel` (mysql2 promise pool) | AuditLogModel.js:6,70,141…, MenuRecipeModel.js:5,164,284 | Guaranteed 500 if re-wired | **Med** | Fix `db.promise()`→`db` or delete modules | 0.25 |
| **BUG-26** | Print | **[Low, CONFIRMED]** Restart re-queues in-flight print jobs → duplicate tickets | PrintQueue.js:332-345 | Duplicate prints after crash | **Low** | Mark jobs "spool-confirmed" before clearing | 0.5 |
| **BUG-27** | Socket | **[Low, CONFIRMED]** `room-service-waiter-assigned` emitted, consumed nowhere | roomServiceDeliveryRoutes.js:65 | Dead emit | **Low** | Add FE handler or remove emit | 0.1 |
| **BUG-28** | Sequence | **[Med, CONFIRMED]** `kot_no` no UNIQUE → silent collision after reset; `invoice_no` deterministic-per-booking collides on 2nd same-day invoice (hard-fail, no regenerate) | kitchenController.js:94-104, InvoiceModel.js:77-78 | Wrong KOT sync; invoice 500s | **Med** | UNIQUE `kot_no` + atomic generate; `HOTINV…-2` suffix on collision | 1 |
| **BUG-29** | Tooling | **[Med, CONFIRMED]** `npm run test:jest` `testMatch **/*.test.js` would sweep plain-node `process.exit` scripts → broken | jest.config.js | Backend jest gate unusable | **Med** | `testPathIgnorePatterns` / split runner | 0.5 |
| **BUG-30** | Schema | **[Med, CONFIRMED]** `ChartOfAccountsModel.seed()` invalid SQL (dead) | ChartOfAccountsModel.js:52-58 | None today | **Low** | Delete | 0.1 |
| **BUG-31** | Tooling | **[Med, CONFIRMED]** `run-tests.sh` + playwright config need a live DB + Mac Chromium path — fresh-clone gate is not runnable | run-tests.sh, playwright.config.js | CI blocker | **Med** | Parametrize scratch-DB + Chromium path | 0.5 |
| **BUG-32** | Schema | **[Low, CONFIRMED]** `bookings.refund` / `updateAdvance` mirror UPDATEs can orphan on failure (covered by BUG-02) | bookingController.js:2323/2413 | Stale rollups | **Low** | (fixed by BUG-02) | — |
| **BUG-33** | Money | **[Low, shape-confirmed]** `buildInvoicePayload` mixed "additive" vs "take-larger" paid-amount logic on one object | InvoiceModel.js:643-703 | Invoice display can disagree with net | **Low** | Unify on one source | 0.25 |
| **BUG-34** | Schema | **[Low, CONFIRMED]** `audit_logs` 3 coexisting shapes, live writer vs dead richer model disagree on columns | AuditLogsModel.js:13 vs AuditLogModel.js:7 vs app.js | Audit query can't index uniformly | **Low** | (fixed by BUG-15/25) | — |
| **BUG-35** | Security | **[Med, CONFIRMED]** No global rate limiter; ZK device password plaintext in DB (default `00000000`) | security.js:208-239, zk_attendance_machines | LAN abuse surface | **Med** | Optional global limiter; hash/rotate device creds | 0.5 |
| **BUG-36** | Socket | **[Low, CONFIRMED]** Socket connections unauthenticated — boards visible to any connected client | app.js:57-67 | Data exposure if port exposed | **Low** | Token-verify on socket handshake (re-evaluate only if non-LAN) | 0.5 |
| **BUG-37** | DB | **[Med, CONFIRMED]** Index gaps on high-churn tables (§8.4) | DDL vs model queries | Full-scan hot tables | **Med** | Apply §8.4 DDL (via `addKeyIfMissing`) | 0.75 |
| **BUG-38** | Frontend | **[Med, CONFIRMED]** Hinglish user-facing string in Accounts (F-34); `window.confirm` destructive deletes | Accounts.jsx:1729, :1056 | Polish inconsistency | **Low** | i18n pass + modal-confirm | 0.25 |
| **BUG-39** | Config | **[Low, CONFIRMED]** `ecosystem.config.cjs` (frontend) hardcodes `C:/Users/maaba/resort/...`; `.env` carries a live ngrok URL | frontend/ecosystem.config.cjs, frontend/.env | Deployment fragility | **Low** | Parameterize; remove ngrok before go-live | 0.25 |
| **BUG-40** | Docs | **[Low, CONFIRMED]** README lists Razorpay/Google as available; both unimplemented (F-24/F-25) | README §Prerequisites | Overstated capability | **Low** | Mark both "not implemented / pending" | 0.1 |

**Separate — Confirmed vs Potential/Suspected:**
- **Confirmed (reproduce in source):** BUG-01,02,03,04,05,06,07,09,10,18,19,20,25,26,27,28,29,30,32,33,34,35,37,38,39,40 (+11,12,13,21 shape-level).
- **Suspected (need live DB / concurrency):** BUG-01's *live dupe presence* (last cleanup `7c330cf` left 0 groups on 2026-10-26; re-verify — the "40" was the test-fixture count, not a live count), BUG-11 trigger, BUG-14 magnitude, `settlePendingBill` on legacy `invoices` rows, negative-stock at runtime, PID-recycle double ZK pull (Linux cluster), AccountsModel legacy dedupe live impact.
- **Unverified (out of scope here):** ZKTime device behavior, WASachiva gateway delivery, printer shares, ngrok reachability — all external.

---

## 20. Potential Risks & Audit Limitations

**Audit limitations (explicit, per the brief's rule 10):**
- **No live MariaDB** was reachable from this host (no `mysql` client, no running server) — the effective-schema, collation, index, and dupe-count findings are **static**; they must be re-confirmed against the production schema in a follow-up (a `DESCRIBE`/`SHOW COLLATION`/`COUNT` pass, ~0.5 day).
- **External integrations not probed** (no network calls sent): WASachiva delivery semantics, ZKTime device, printer shares, ngrok. Their *code paths* are audited; their *runtime behavior* is assumed correct-by-construction and marked suspected.
- **No test execution** — coverage claims are from reading test code, not running it; flaky-suite judgments are from the assertions' shape.
- **The 500 MB `resort_backup_20261102_130752.sql`** was not parsed (untracked artifact) — a real reconciliation against it would close the "are the dupes still live?" question.

**Top residual risks (beyond the issue register):**
1. **Operator risk on a single box** — `npm run reset` is a one-prompt-away full data wipe; with backups off by default (BUG-06) a wrong `reset` on the live schema is unrecoverable. The reset tool's pre-backup is the only guard and it's also same-disk.
2. **`git pull + restart` on a live DB** has no pre-deploy backup hook — a bad schema-v4.sql push or a failed migration leaves the box down at the hotel's busiest hour.
3. **Money trust on a non-transactional core** (BUG-02/03) means a crash mid-day leaves the day's bookkeeping inconsistent; `ledger-readonly.cjs` is the reconciliation, but it's a manual nightly ritual.
4. **Concurrent POS on one bill** (BUG-09/11) is the most likely *live* corruption path in a real restaurant (two staff, one bill) — the `parallel-writes` test that would catch it is orphaned.

---

## 21. Missing Features & Incomplete Modules

- **Not implemented (README-overstated):** Razorpay online payments (BUG-40/F-24), Google OAuth (F-25).
- **Structurally incomplete:** banquet P&L in the double-entry ledger (BUG-21); a global API rate limiter (BUG-35); authenticated `/uploads` (BUG-08); any form of off-site/retained backup (BUG-06); CI (BUG-31).
- **UI-only / pending:** website-dining reservation public-code flow is backend-complete but has **no frontend page** (only the service `websiteDiningService.js` + API) — the "website" half is unbuilt in this repo; room-service delivery board is backend+socket complete, UI is the waiter queue only.
- **No e2e coverage** for KOT flow, housekeeping writes, payroll, print, backup, ZK (§15).
- **Dead-code mass** (BUG-19) is the inverse of "missing" — the largest *reduction* opportunity, not a build opportunity.

---

## 22. Recommended Architecture Improvements

Sequenced by leverage; **no migration, no microservices** (per the brief's rule 8) — all of these are in-place:
1. **Single schema owner** (BUG-15/16/17): collapse all app-level DDL into `schema-v4.sql` (as `20261018` already did for accounts), delete losing shapes, uniform `ENGINE/CHARSET/COLLATE`, add the §8.4 indexes, add FKs/delete-guards on money tables. *This is the biggest correctness+performance+consistency win in one pass.*
2. **One transactional money core** (BUG-01/02/03): route every money write (refund/advance/cancel/createGuest/check-in/saveOrder/closeToken) through a `withLedgerTransaction`-style helper with `FOR UPDATE` + idempotency keys; re-apply the per-bill `MAX(id)` dedupe on all read paths.
3. **Centralize income predicates** (BUG-14) into one query module consumed by both dashboards and Accounts — eliminates the "two incomes" class of bug.
4. **Auth-protected, signed-URL uploads** (BUG-08) instead of the open `/uploads` static mount.
5. **One axios client** (BUG-18) — delete `BookingFlow.jsx`'s divergent instance; restore the audit-header + 401 parity.
6. **Delete the 15k dead lines** (BUG-19) in a reviewed sweep.
7. **CI that runs the DB-agnostic gates** (BUG-31) + a scheduled full `run-tests.sh` on a scratch-DB runner.

---

## 23. Prioritized Remediation Roadmap

**P0 — before any unsupervised financial operation (≈4.5 dev-days).** Money-critical, all confirmed:
1. Re-apply payment dedupe + live cleanup + regression test (**BUG-01**, 1.5d)
2. Transactionalize refund/advance/cancel/createGuest/check-in (**BUG-02**, 2.5d)
3. `saveOrder` server-amount + single tx + re-save guard (**BUG-03**, 1d)
4. `processBillPayment` remainder-collect fix (**BUG-09**, 0.5d) — *unblocks real POS*
5. `SELECT … FOR UPDATE` on chef-issue/waste/transfer (**BUG-04**, 0.5d)
6. ZK commit-then-delete (**BUG-10**, 0.5d)
7. Point `repair:payments`/`seed` at real files (**BUG-05**, 0.25d)
*(P0 sub-total ≈ 7 dev-days including test.)*

**P1 — production hardening (≈9 dev-days).**
8. Backup: default-on + retention + off-box + restore drill (**BUG-06**, 2d)
9. Auth-signed uploads (**BUG-08**, 1d)
10. Banquet-cancel money fields (**BUG-07**, 0.5d) + banquet P&L decision (**BUG-21**, 2d)
11. Delete `BookingFlow` second client (**BUG-18**, 0.5d); delete 15k dead lines (**BUG-19**, 2d); fix `test:jest` + `run-tests.sh`/Chromium (**BUG-29/31**, 1d); `round2` unify (**BUG-22**, 0.25d)

**P2 — architecture & consistency (≈7 dev-days).**
12. Single schema owner + uniform DDL + indexes + money FKs (**BUG-15/16/17/37**, 5.5d)
13. Centralize income predicates (**BUG-14**, 1d); KOT↔bill re-sync (**BUG-12**, 0.5d)

**P3 — polish & docs (≈3 dev-days).**
14. i18n sweep / modal-confirms / icon consolidation (**BUG-38/19**, 1d); rate limiter + ZK creds (**BUG-35**, 0.5d); socket-auth re-eval (**BUG-36**, 0.5d); README/mark-dead corrections (**BUG-40/23/24/30/33/39**, 1d); OpenAPI + Postman (from §7, 1d).

**Total ≈ 24 dev-days** of code work + ~3 dev-days of infra/CI + ~2 dev-days of live-DB verification + testing ≈ **~30 dev-days (≈6 weeks single-developer, or ~3.5 weeks with 2 developers).**

---

## 24. Development Effort & Cost Estimation

| Workstream | Dev | QA/Regression | Total |
|---|---|---|---|
| P0 money-critical | 7 | 1.5 | **8.5** |
| P1 hardening | 7.5 | 1.5 | **9** |
| P2 architecture | 7 | 2 | **9** |
| P3 polish + docs | 3 | 0.5 | **3.5** |
| CI + scratch-DB runner | 2 | 0.5 | **2.5** |
| Live-DB verification pass | 0 | 2 | **2** |
| **Grand total** | **~26.5 dev-days** | **~7.5 QA-days** | **~34 person-days** |

At a blended ~$120–150/dev-day for a senior full-stack + DBA effort: **≈ $4,000–$5,100** all-in, or **~7–8 weeks single-developer / ~4–5 weeks with two** (money-critical P0 is the only hard-gated path; P2/P3 can proceed in parallel). **Excluded:** implementing Razorpay or Google (out of scope; +5–8 days each if desired), off-site backup infra (hardware), and the one-off live-schema reconciliation.

---

## 25. Production Readiness Assessment

**Not ready for *unsupervised* financial operation as-is.** Ready for *supervised* daily operation with manual reconciliation, and conditionally ready for go-live after P0.

| Dimension | State | Blocking for go-live? |
|---|---|---|
| Functional completeness | **Strong** — all 13 modules wired end-to-end, 0 broken API mappings | No |
| Data consistency | **Weak** — non-transactional money core (P0), dedupe regression (P0), orphan-prone money tables (P2) | **Yes (P0)** |
| Business-logic accuracy | **Strong core, weak edges** — split/GST/ledger math is paise-exact & test-locked; kitchen/advance/settle edges race (P0/P1) | Yes (P0) |
| API reliability | Good (central error handling, process-level guards, rate-limited auth); no global limiter | No |
| DB performance | Adequate for single-resort scale; index gaps (P2) | No |
| Security | Good posture (loopback prod bind, per-request RBAC, secret hygiene); open `/uploads` (P1), unauth sockets (P3) | No (P1 recommended) |
| Infrastructure | **Weakest** — single box, backups off, untested restore, no log rotation | **Yes (P1)** |
| Monitoring | Absent (PM2 only) | No |
| Backup/DR | **Inadequate** (BUG-06) | **Yes (P1)** |
| Testing | Deep but orphaned; no CI | No (P1/CI) |
| Scalability | Fine for the model; don't force it | No |
| Maintainability | Mixed — strong ledger core; 21.5k-line god-components + 15k dead lines drag it down | No (P1/P3) |

**Go-live blockers (must resolve first):** BUG-01, BUG-02, BUG-03 (money integrity), BUG-06 (backup on + tested restore), and a **live-DB verification pass** (§20) confirming the dedupe/collation/index findings against the real schema.

---

## 26. Final Go-Live Recommendation (CTO-level)

- **Can the existing project be continued? Yes — decisively.** The architecture is sound, the money core is strong, and the codebase is unusually well-audited already (50+ internal reports). This is a *fix the edges, add the safety nets* job, not a rewrite.
- **Reusable as-is:** Accounts ledger engine (double-entry, paise, fault-injection tested), Restaurant POS split math (M-F09), payment idempotency (M-F10), Banquet paise snapshot + no-advance-shrink refund (M-F08), Inventory GRN transactions, ZK auto-sync crash-safety, the print queue, `dynamicSettings` in-app connectors, `RoleDashboardShell` dashboards, the Reports UI.
- **Needs fixing (P0):** `bookingController` money flows (refund/advance/cancel/createGuest/check-in), `kitchenController.saveOrder`, `processBillPayment` remainder, the 5 dedupe read paths, chef-issue locks, ZK manual-sync delete, `repair:payments`/`seed` scripts.
- **Needs redevelopment: none.** The two "structural" items (schema-shape unification, centralized income predicates) are *refactors within existing files*, not rewrites.
- **Biggest technical risks:** (1) money corruption on crash/concurrency (BUG-02/03/09/11), (2) total data loss from a single-box + off-by-default backup (BUG-06), (3) first-writer-wins schema divergence (BUG-15) surfacing on a clean install, (4) over-refund via the dedupe regression (BUG-01) — latent today (live DB last proven clean), becomes active on any restore/re-entry.
- **Must complete before production:** P0 (money) + P1 backup/uploads + a live-DB verification pass.
- **Recommended sequence:** P0 → live-DB reconciliation (`ledger-readonly.cjs` + dupe/collation check) → P1 → P2 → P3 → CI. Ship P0+P1 as a tagged "financial-safety" release; P2/P3 follow.
- **Infrastructure improvements needed:** off-box backup target + retention + restore drill; log rotation; a scratch-DB CI runner; (optional) a second internal disk or LAN SMB share for backups.
- **Realistic remaining effort:** **~34 person-days** (~$4,000–5,100; ~4–5 weeks with two developers) to reach a defensible production state.
- **Final recommendation: CONDITIONAL GO.** Proceed with continued development. The system is a capable, genuinely strong foundation. **Do not run unsupervised financial operations until P0 (money transactionality + dedupe + live reconciliation) and P1-backup are complete** — at which point it is ready for production with the P2/P3 work tracked as normal backlog. The single most valuable 3 days are: re-apply the dedupe, transactionalize the 6 money paths, and switch on a retained off-box backup.

---

*Prepared by a 6-workstream static audit (API surface · money/business logic · database · frontend · integrations/dataflow · testing/completeness) plus direct review of deployment, security, and git history. Every "confirmed" finding was re-verified in source by the lead auditor this session; "suspected" findings require the live-DB pass in §20/§25. No credentials or live secrets are reproduced in this report.*



