# Local concurrency and role workflow checks

23 December 2026

Run from the backend with QA_SCHEMA set to a local MariaDB template. The runner copies table definitions into a disposable schema, inserts synthetic users and business data, disables outbound WhatsApp and auto-print, then drops that schema. Set PLAYWRIGHT_CHROMIUM_PATH for a local Edge installation if needed.

- npm run test:roles runs the full API gate and denial suite, finance checks, staff checks and concurrency tests.
- npm run test:workflows skips the long restricted-action replay.
- npm run test:role-browser runs the built frontend against a local Express server.

## Coverage

The browser run passed all ten built-in roles. Eight custom roles passed the profile and restricted-action checks in a separate run after correcting the selector for an empty branding heading. Browser tests use signed sessions. Staff password login, role changes and revocation are exercised in the API suite.

| Role | Selected business checks |
| --- | --- |
| Admin | Employee creation, permissions save and stale edit rejection, payroll correction, inventory stock edit |
| Manager | Task assignment, attendance and banquet screens |
| Reception | Payment capture, guest and history screens, housekeeping request |
| Housekeeping | Notification completion and room screens |
| Cleaner | Assigned task status transitions, attendance and profile |
| Staff | Own attendance and salary, rejection of another employee's task update |
| Kitchen | Order preparation and kitchen screen |
| Chef | Ready status, order history and inventory workspace |
| Waiter | Order pickup and service, payment board request count |
| Accounts | Concurrent income posting, summary, bank reconciliation screen |
| Custom | Profile, granted module reads or revoked access, administrative restrictions |

All 3,246 forbidden reads and 4,142 forbidden writes returned 403 in the full API replay. The matrix covers shared gates with representative inputs. It does not enumerate every permitted record, ownership state or custom grant combination.

## Load measurements

The HTTP exercise uses distinct authenticated users, 12 sequential requests per user, one third identity checks and two thirds role-specific reads. It excludes browser rendering and login time. This is a short local workload on small fixtures, not a sustained capacity guarantee.

| Users | Requests | Requests/s | Median ms | p95 ms | p99 ms |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 5 | 60 | 31 | 13 | 277 | 476 |
| 20 | 240 | 84 | 51 | 226 | 567 |
| 50 | 600 | 76 | 207 | 2266 | 3821 |

Ten simultaneous inventory reads passed. Ten pickup attempts for the same assigned waiter and ticket produced one success and nine conflicts. An intermittent deadlock in simultaneous ledger creation led to shared initialization and bounded retries on confirmed database deadlocks. The first post-fix run wrote 100 unique receipts in 20 batches of five in 1,086 ms. Every receipt had two balanced ledger lines and combined net income rose by INR 10,025.

A second run with finance fixtures passed all 900 reads and another 100 receipts in a fresh disposable database. The receipt batches took 750 ms. The p95 values at 5, 20 and 50 users were 191, 395 and 721 ms respectively. At 50 users median latency was 185 ms, p99 was 1,651 ms and throughput was 96 requests/s. The variation in tail latency at 50 users warrants profiling before setting a service target.
