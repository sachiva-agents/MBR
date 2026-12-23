#!/usr/bin/env bash
# Local regression gate. QA_SCHEMA identifies a local MariaDB template.
set -u
cd "$(dirname "$0")"
fail=0

: "${QA_SCHEMA:?Set QA_SCHEMA to the local schema template}"

echo
echo "=== backend suites ==="
for suite in jest install dates finance stay roles backup volume; do
  (cd Maa-Baglamkhi-Resort-Backend && npm run "test:$suite") || fail=1
done

echo
echo "=== frontend unit (jest) ==="
(cd Maa-Baglamkhi-Resort-frontend && npm test && npm run build) || fail=1

echo
echo "=== frontend browser fixtures ==="
for suite in restaurant-flow banquet-flow waiter-assignment dashboard-layout role-layout screen-layout reports-review forms-review operations-exports; do
  (cd Maa-Baglamkhi-Resort-frontend && node "tests/$suite.mjs") || fail=1
done

if [ "${RUN_LIVE_TESTS:-0}" = 1 ]; then
  (cd Maa-Baglamkhi-Resort-Backend && npm test) || fail=1
  (cd Maa-Baglamkhi-Resort-frontend && npm run test:e2e) || fail=1
fi

echo
if [ "$fail" -eq 0 ]; then echo "GATE: GREEN"; else echo "GATE: RED"; fi
exit "$fail"
