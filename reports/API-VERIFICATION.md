# Resort API verification

## Reproduce the checks

Use a disposable local MySQL database with the resort schema, test admin login, seeded role accounts, room categories, payment methods and the booking and invoice fixtures used by the scenario suite. The tests insert, modify and delete data. They also save temporary upload and print files. Do not use a production database or a copy containing real guest data.

From the backend directory, set NODE_ENV to test and point DB_NAME and DB_NAME_TEST at the same scratch schema named mbr_booking_ followed by digits. Run `node test/verify-api.cjs`. Both applications need their dependencies installed. The runner uses a random loopback port, disables outbound WhatsApp delivery and exercises the standard and alternate route mounts. It simulates the printer transport, backup client processes, gateway connection check and ZK device I/O. The fixture for reprinting simulates a completed job and verifies the queued copy. No physical print or external message is required for it to pass.

From the frontend directory, use the same test environment and an installed Playwright Chromium. Run `node tests/dashboard-roles.mjs` with QA_WORKSPACES set to 1 for page loads beyond the dashboards. Run `node tests/folio-guest-regression.mjs` for the deterministic invoice and guest navigation examples. The dashboard checks use signed test sessions with the Express application and MySQL. The guest regression substitutes fixture responses. The browser checks cover selected workflows and page loads.

## Reading the results

- [Frontend requests](frontend-contract.md) lists Express paths, HTTP methods, aliases and source references. Dynamic requests use representative inputs.
- [Routes without a direct caller](frontend-gaps.md) groups route definitions by purpose. An absent reference does not automatically justify a new control in the UI.
- [GET responses](api-reads.json) records the HTTP result for each tested path with representative parameters.
- [Write coverage](write-coverage.md) records successful paths per handler. A handler may have more than one URL. The runner fails for missing successful writes or observed 5xx writes. Tests include explicit negative cases, so a path can have both successful and rejected requests.
- [Shared middleware matrix](role-gates.csv) exercises the registered authentication and role middleware while bypassing controllers, uploads and other handlers. A 204 means the request passed these gates, 401 means no accepted session and 403 means access denied. The synthetic custom columns represent the configured test roles. This matrix cannot establish record ownership or all combinations of custom permissions. The staff test separately checks task ownership, permission changes and revoked sessions.

## Rollout checks

The schema initializers add fields for room bill source references, guest document metadata, delivery estimates and bank reconciliation. Restaurant menu writes add missing happy-hour columns. Review schema changes on a staging copy before deployment. Existing bills without source references are not backfilled. Room service uses the frontend's existing 5% rate. Confirm the configured business rate before rollout. Check receipt paper output, device connectivity, delivery to a designated WhatsApp test recipient and recovery of a real backup into an isolated restore target before relying on those integrations.
