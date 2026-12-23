# Concurrent requests and custom role checks

23 December 2026

## Local measurements

The API ran on loopback against disposable MariaDB schemas copied from the local template without operational records. Each simulated user had a distinct account and a signed session. Each sent one request at a time with no think time, alternating one identity check with two role-specific reads. The profile covers ten standard roles. The QA runner raises the local rate limit to isolate application throughput. Browser rendering, WAN latency, login bursts and sustained writes are outside these measurements.

| 75 users, 12 seconds per run | Before | After |
| --- | ---: | ---: |
| Completed requests | 2,596 | 3,248 |
| Requests per second | 206 | 265 |
| Median | 259 ms | 239 ms |
| p95 | 637 ms | 561 ms |
| p99 | 2,534 ms | 783 ms |
| Housekeeping p95 | 8,702 ms | 898 ms |
| Hotel rooms p95 | 2,658 ms | 794 ms |

The slowest endpoints completed relatively few baseline requests (16 housekeeping and 40 room reads). Single-run percentiles vary. The short comparison measured schema initialization changes. Additional report metadata caching and waiter ownership checks were in place for the long run.

| Duration | Users | Reads | Failed | Requests/s | Median | p95 | p99 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 120 seconds | 75 | 25,488 | 0 | 210 | 258 ms | 1,009 ms | 1,841 ms |
| 30 seconds | 50 | 9,076 | 0 | 301 | 134 ms | 353 ms | 592 ms |

The throughput calculation includes draining pending audit writes. The 75-user run recorded 1,959 ms p95 for housekeeping and 1,822 ms p95 for room reads. Time in concurrent database calls overlaps. Audit writes and session lookups accounted for the most cumulative time. These remain enabled. The load test also sent ten parallel inventory requests and followed the read phase with 20 batches of five concurrent receipts. All 100 receipts were unique and balanced with INR 10,025 net.

Schema checks and default category seeding now share successful initialization. Restart the backend after schema changes. Existing room category prices and units are preserved on bootstrap. Room data and session grants are queried live.

## Permission coverage

The permission runner executed 22,846 checks on 564 API routes, using the real Express authentication and shared role middleware in a disposable process with business handlers replaced. It used empty grants, all 38 individual grants, all grants together and complements of winning sets. See [custom-grants.csv](custom-grants.csv). A yes in default_access indicates the shared gate allowed access without custom grants. Downstream record checks still apply.

A separate branch test explores both answers to each membership query that can affect the custom access decision and counts unexamined bits at each leaf. It checks that the allow and custom override flags equal their single-grant union across all combinations of the seeded catalog for the captured request shapes. This is a test of the shared decision logic. The runner does not execute every combination as a separate HTTP session.

Twelve grants did not independently open a route in the current shared gate matrix. They are users.update, settings.update, invoices.delete, invoices.pdf, attendance.manage, payments.update, payments.delete, backups.manage, settings.connectors, zk.manage, notifications.manage and reports.financial. Some actions have administrator restrictions, use another grant or lack a matching route. This report leaves those restrictions intact.

The staff integration suite completed 106 API checks with real controllers. Coverage includes two waiters with the same display name, active visit ownership, ready orders, chef and kitchen lists, board ownership, pickup races, lock release, serving, private notification visibility and mutation, assignment lists, counts and status updates, attendance and salary identity, custom grant changes and session revocation. Shared team boards still show team orders. Individual record checks are scenario-based and do not establish correctness for every historical data shape.

## Run locally

From the backend with QA_SCHEMA set to the local template, use npm run test:permissions for the grant matrix. For the long run set QA_LOAD_USERS to 75 and QA_LOAD_SECONDS to 120 and run npm run test:load. The account used by the runner needs local scratch schema privileges. Temporary records are discarded after each run.
