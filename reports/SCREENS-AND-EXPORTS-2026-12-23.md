# Screen, permission and export review

Local QA, 23 December 2026

## Access review

The [custom grant matrix](custom-grants.csv) covers shared authentication and role middleware. The following explanations are available in Payroll under Roles & Permissions. Existing grants and route restrictions were preserved.

| Permission | Current effect |
| --- | --- |
| users.update | Only admins can edit other users. Profile edits use self-service access. |
| settings.update | Only admins can change resort settings. |
| invoices.delete | There is no invoice deletion endpoint. |
| invoices.pdf | Customer invoice PDFs use invoices.read. This option does not grant separate PDF access. |
| attendance.manage | Attendance administration also requires an eligible built-in role. |
| payments.update | There is no general payment update endpoint. |
| payments.delete | There is no general payment deletion endpoint. |
| backups.manage | Backups require the admin role. |
| settings.connectors | Connector settings require admin access. |
| zk.manage | Device administration requires the admin role. |
| notifications.manage | Broadcasts require admin or manager access. Personal inbox access is automatic. |
| reports.financial | Financial reports use reports.read or accounts.read, depending on the endpoint. |

## Browser evidence

- 72 fixture routes opened without unexpected redirects or outer horizontal overflow at 390, 768 and 1440 pixels. Reviewed desktop screenshot sheets. The count includes aliases, including several hotel steps that need a selected booking. Layout checks alone cannot prove correct navigation.
- Booking History and Payment History had opened All Bookings. Direct links now load their respective records. Tested both with named fixture records and refreshed payment history.
- Opened 25 form states across accounts, attendance, assignments, employee management, inventory, payroll, hotel, restaurant, user management, settings, devices and payment desk. The form smoke test checks visible inputs and JavaScript errors. It does not submit every form.
- Chromium with isolated MariaDB created, edited, reloaded and verified units, menu categories, income and expense. INR 525.75 had displayed as 526. The revised amounts of INR 625.75 were visible after reload.
- A separate browser run created a booking, edited guest email and address, reopened the edit form, checked in, transferred restaurant charges, verified INR 1,695 due, collected payment and checked out at zero. A timed-out run passed on a fresh database when run separately.
- Additional fixture checks passed for restaurant payments, waiter assignment, banquet reservation save and reload, branding edits, employee dialogs and a multipage mobile invoice download.

## Export evidence

| Path | Verified |
| --- | --- |
| Reports | Eight populated fixture CSV downloads and corresponding print tables. Room report PDF checked across two pages. |
| Reports Suite | All 33 fixture CSV downloads. Filtered single print matches the selected rows. Combined PDF contains all 33 sample reports in six pages. |
| Reports Suite API | All 33 JSON and CSV responses checked for header, encoding-sensitive text handling, MIME type and attachment name. Four endpoints returned populated rows in the isolated period. |
| Operations | Booking and assignment CSV downloads. Housekeeping amenities, checkout, inspections, lost and found, costing and roster CSVs exercised by mounting the actual modals with sample data. |
| Invoices | Hotel, restaurant and banquet PDF regression checks. Kitchen ticket and banquet browser previews. Missing guest, room and payment details no longer use illustrative customer data. |

The API export now begins with column headings and places summary values at the end in full-width rows. Consumers that expected comment lines before the headings need to account for that change. Both CSV paths guard formula-like text and keep signed decimal values numeric.

## Reproduction

Use a local MariaDB template in QA_SCHEMA and set PLAYWRIGHT_CHROMIUM_PATH if Playwright needs an installed Edge executable. Run npm run test:reports, npm run test:stay-browser and npm run test:edit-browser from the backend. Run npm test, npm run build and the Node browser scripts in frontend/tests named screen-layout.mjs, forms-review.mjs, reports-review.mjs, operations-exports.mjs and header-reports.mjs from the frontend. Run the browser scripts sequentially.

## Limits

The screen review is a mix of screenshot inspection, fixture-backed interactions and isolated database checks. It does not certify every edit, device-specific interaction or data-dependent dialog. Report fixtures verify format and selected values. They do not validate every report calculation against populated financial ledgers. Physical paper output and real staff acceptance remain untested.
