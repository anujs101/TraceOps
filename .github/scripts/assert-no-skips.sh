#!/usr/bin/env bash
# Fail CI if any vitest run failed, skipped or todo'd a test, or if not every workspace reported.
# A skip is not a pass: the DB tests skip themselves when TRACEOPS_DATABASE_URL is unset.
# Usage: assert-no-skips.sh <test-log> [expected_workspaces=4]
set -euo pipefail
log="${1:?usage: assert-no-skips.sh <test-log> [expected_workspaces]}"
expected="${2:-4}"

clean="$(sed -E 's/\x1b\[[0-9;]*[A-Za-z]//g' "$log")"
summary="$(grep -E '^[[:space:]]*(Test Files|Tests)[[:space:]]' <<<"$clean" || true)"

echo "--- vitest summaries ---"
echo "${summary:-<none>}"
echo "------------------------"

fail=0
if grep -Eq 'failed' <<<"$summary"; then
  echo "FAIL: a vitest summary reports failed tests or files"; fail=1
fi
if grep -Eq 'skipped|todo' <<<"$summary"; then
  echo "FAIL: a vitest summary reports skipped or todo tests"; fail=1
fi
if grep -q 'DB tests SKIPPED' <<<"$clean"; then
  echo "FAIL: TRACEOPS_DATABASE_URL was not set, DB tests were skipped"; fail=1
fi
runs="$(grep -cE '^[[:space:]]*Tests[[:space:]]+[0-9]' <<<"$clean" || true)"
if [[ "$runs" -ne "$expected" ]]; then
  echo "FAIL: expected $expected workspace test summaries, found $runs"; fail=1
fi
if [[ "$fail" -ne 0 ]]; then exit 1; fi
echo "OK: $runs workspaces, 0 failed, 0 skipped, 0 todo"
