# MBR audit follow-up, 22 December 2026

This is a local implementation and QA record for the high-priority findings from the 21 December audit. It does not certify a production deployment.

| Finding | Change and evidence |
| --- | --- |
| BUG-01 | Completed payments sharing an explicit idempotency reference and payment scope count once. Separate equal instalments count separately. The configured local database contained zero completed payments. Unkeyed historical matches need review before any correction. |
| BUG-02 | Guest creation, advance, refund, cancellation and check-in use transactions per API request. Tested concurrent retries, refund limits, discount balance checks and rollback after a forced booking update failure. The multi-request booking wizard still has separate save operations. |
| BUG-03 | Kitchen save locks the ticket, computes the amount from saved lines and closes it in the same transaction as the income entry. One concurrent retry returned 409. |
| BUG-04 | Stock checks lock rows. Two issues of seven units against ten left three. Batch transfer and reversal conserved stock. Transfers without recorded batch movements require reconciliation before editing or deleting. Legacy aggregate inventory tracks transfers in its ledger only. |
| BUG-05 | Seed points to the existing test-data script. Payment repair defaults to a dry run. Neither was run against production. |
| BUG-06 | New backup settings default to daily at 03:00. The local database drill verified dump, local mirror, retention and restoration. Existing settings remain unchanged. |
| BUG-07 | Cancellation clears dues and labels held funds as refund pending. Recording the actual refund reduces net receipts. No bank refund is initiated. |
| BUG-08 | Private file links are signed. Guest document links last 30 minutes and shared invoice links last 24 hours. Tested valid, altered, missing and expired signatures. Check that the production proxy routes uploads through Express. |
| BUG-09 | A bill for INR 1,000 with INR 400 received collected INR 600 and rejected a repeat. |
| BUG-10 | Manual device clearing is disabled to protect unseen punches. Monitor device capacity. No physical device was connected during verification. |
| BUG-13, BUG-18 | Tightened the legacy room-charge eligibility check and moved booking requests to the shared HTTP client. Network errors on writes now require an explicit retry. |

## Verification and deployment

Run `npm run test:finance` in the backend with `QA_SCHEMA` naming a local schema template. The test copies table definitions only. Both this test and `npm run test:backup` create and remove a randomly named database on local MariaDB. Use an isolated local instance and set `QA_USER` and `QA_PASSWORD` for an account with those permissions. The restore drill needs the MySQL client and dump tool.

The frontend passed 80 Jest tests, its production build and the mocked browser flows in `tests/restaurant-flow.mjs`, `tests/banquet-flow.mjs` and `tests/waiter-assignment.mjs`.

For a new installation, `BACKUP_DIR` defaults to the service user's mbr-backups directory. Existing installations should verify the backup settings in Admin. Set `BACKUP_MIRROR_DIR` to a separately secured mounted backup destination. `BACKUP_KEEP_FILES` defaults to 30 for newly named local dumps. The external destination needs its own retention policy. Test a restore from that destination before relying on it.

Production history, physical printers, live WhatsApp delivery, a physical attendance device, and an off-host restore remain unverified. Schema consolidation and the wider audit register remain open.

## Financial and kitchen follow-up

| Finding | Implementation and local evidence |
| --- | --- |
| BUG-11 | The split endpoint requires a complete batch. Two concurrent saves of a ₹100 draft left three rows worth ₹100. Partial payment prevented replacement. Older clients sending individual rows require an update. |
| BUG-12 | Table and room menu submissions link each kitchen line to its token and sales line. Quantity edits and removals update pending tickets in the same transaction. A forced ticket failure rolled back the room order. Legacy tickets without stable IDs need manual review. |
| BUG-14 and BUG-21 | Accounts and dashboard cash totals use completed receipts less refunds plus signed manual income from balanced entries. Banquet saves post changes in cumulative receipts and refunds to payments. The test verified ₹6,500 less ₹500 across summaries and the monthly chart. No duplicate journal legs are created. Legacy departmental P&L fallbacks can differ from cash reports. Reconcile historical advances before deployment. |
| BUG-28 | Invoice generation locks the booking and preserves earlier records. Collision fixtures for both invoices and kitchen tickets retained the original number and used a suffix for the new record. The configured resort_management1 database has the unique ticket index. |

The invoice response, PDF data and folio all returned ₹700 due for ₹1,045 in charges, ₹45 folio discount, ₹100 booking discount and ₹200 net receipts. Two concurrent regenerations retained a single line. The stay API test verified paid checkout and rejection with ₹1,695 outstanding. It also rejected wrong-room and repeated transfers. The browser scenarios above used mocked responses.

## Database and operational review

On 22 December the configured MariaDB database `resort_management1` had zero transactions, zero payments and zero registered attendance machines. The historical report is for a different dataset. Its 23 missing journals and 13 unbalanced journals totalling ₹39,000 still need review against populated records. No replacement accounting entries were created.

| Area | Local evidence |
| --- | --- |
| Schema and indexes | Eight indexes and four restrictive payment foreign keys applied after an isolated test. A repeat planning run returned no pending statements. Linked hotel and banquet bookings now return 409 on deletion. |
| Installation | Eleven restaurant and payment table definitions now come from schema-v4.sql. The clean installation test creates an empty database, imports the schema, checks those definitions and initializes restaurant, kitchen and accounts models. Existing installations may have other legacy column differences. |
| Security | Rate limit defaults to 1,200 requests per minute per IP. Use API_RATE_LIMIT_PER_MINUTE to tune for shared networks. Socket subscriptions use the login token and channel permissions. Existing sessions are rechecked every minute. Local proxy checks covered unsigned and signed documents, cache headers, WebSocket delivery and rejected logins. |
| Attendance | The device credential column was widened. New or changed passwords are hashed. Empty edits keep the existing value. The configured database had no existing devices to rotate. A different site with existing credentials should rotate them on the machine and update registration. |
| Print recovery | An interrupted job became failed for operator review while an untouched queued job remained queued. Check physical output before retrying failed jobs. |
| Frontend | Removed nine tracked obsolete files. Tested 72 routes at 390, 768 and 1440 pixels with fixture responses, including a fixed overflow in the hotel step navigation. Nine role dashboards passed five widths and admin passed eight widths. These checks cover layout and selected flows. |
| Regression | 80 frontend unit tests, 17 backend unit tests and 11 database date tests passed. Financial integrity, stay, local backup restoration and clean installation passed. GitHub Actions execution is pending. |

### Repeatable checks

Set QA_SCHEMA to a local database template and use QA_USER and QA_PASSWORD for a local test account with database creation rights. Run `bash run-tests.sh` from the repository root. It creates disposable databases. Browser fixtures use Playwright Chromium or PLAYWRIGHT_CHROMIUM_PATH. Set RUN_LIVE_TESTS=1 only for an isolated running test installation, since the legacy API tests mutate data.

For a different deployment, back up the database, inspect the duplicate query in migrations/20261222_kitchen_ticket_numbers.sql and resolve any duplicates before adding the index. Apply migrations/20261222_device_credentials.sql before saving device passwords. Run `node migrations/20261222_integrity.cjs` from the backend to inspect the proposed changes. Use `--apply` to execute after review. MariaDB commits DDL statements individually. Include schema-v4.sql in the deployed backend package.

The configured environment has no BACKUP_MIRROR_DIR. Verify the actual public proxy, off-host restore, physical print and attendance equipment, live WhatsApp delivery, and the populated production ledger before release.

## Business simulation and permission checks

With QA_SCHEMA set, run `npm run test:roles` in the backend. Set QA_BROWSER_GATES=1 for browser comparisons. The runner creates a disposable database from local table definitions, seeds synthetic users and runs staff, finance and route tests before dropping the database.

- 67 staff and workflow assertions passed. They cover employee creation, individual salaries, attendance, assigned tasks for same-name employees, kitchen history, permission editing and revocation.
- API fixtures returned ₹6,999.50 in net GST payable, ₹17,842.55 in vendor payments, ₹348.75 in petty cash and a ₹16,625.50 increase in net income. The banquet case returned ₹61,950 billed and ₹51,950 due, and preserved a zero GST rate.
- The browser matched direct shared authorization decisions across 564 method/path pairs for 10 built-in roles, eight synthetic custom roles and anonymous requests. The 10,716 results are in [role-gates-isolated.csv](role-gates-isolated.csv). The route probe replaces controllers and route-specific handlers with stubs. It tests middleware consistency and selected access rules. It cannot certify every business action or every combination of custom grants.

## 23 December local verification

The local-only scope defers deployment, physical devices, off-site storage and outbound messages.

- The separate restricted-action suite exercised the unmodified Express route stack on disposable data. All 3,246 reads and 4,142 writes marked forbidden by the role matrix returned HTTP 403. These checks use representative IDs and empty write payloads. They do not establish that every allowed action follows every ownership rule.
- The stay runner passed housekeeping, assignments, waiter service, folio transfers, payments, banquet, print queue and reprint tests. Three generated PDFs passed header and end-marker checks. The hotel download returned application/pdf. WhatsApp delivery was disabled.
- Local daily backups are enabled at 03:00 in the backend host time zone, with files under the user home directory in mbr-backups/resort_management1. The backend must be running for scheduling. A new dump had a completion marker. A disposable database restored from a verified local mirror copy. Daily, weekly and custom schedule tests passed with MySQL dates. The backend unit suite now contains 20 passing tests.
- The offline November snapshot produced 23 missing and 13 unbalanced test journals. The 36 exclusions account for ₹39,000 in absolute differences. The two retained journals balance at ₹1,000 per side. No historical entries were imported or rewritten. The current local ledger is empty.

## Local acceptance checks, 23 December 2026

- Simulated 90 days on an isolated MariaDB schema with 3,600 stays including 360 cancellations, 3,240 restaurant bills and 10,840 payment rows including retries. Net receipts matched INR 5,677,560. The summary went from 4,957 ms to 64 ms and the dashboard from 5,270 ms to 81 ms after grouping retry identities. These are individual local measurements on batch fixtures, without concurrent clients.
- Reviewed rendered hotel, restaurant and banquet PDFs. The restaurant invoice shows two teas at INR 50 plus INR 5 tax. Banquet totals and footer fit on one page. Browser fixture printed 20 room rows across two pages with INR 24,100 due and downloaded CSV.
- Paid and unpaid stay tests, transaction rollback, clean schema bootstrap, 20 backend tests, 80 frontend tests and the frontend build passed. Physical devices, live messaging and operator sign-off remain outside the automated checks.
