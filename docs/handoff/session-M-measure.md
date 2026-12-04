# Handoff: session/M-measure (spec M, onset + resolution measurement, no LLM)

## Done and verified
- `/verify` run this turn: typecheck clean in 4 workspaces; tests with `TRACEOPS_DATABASE_URL` inline, 0 skipped: contracts 139/139, demo-service 50/50, @traceops/app 619/619, web 67/67.
- Export-interval knob (`src/otel.ts`): 5000 default, integer ≥ 500, invalid fails at startup; tested by running the real preload (`scripts/measure/otel-interval.test.ts`).
- `DROP_S` knob (`scripts/run-scenario.ts`, parse in `measure/knobs.ts`): default 60, integer ≥ 60; summary now also records `otel_export_interval_ms` and `drop_s`.
- Analysis (`measure/onsets.ts`, CLI `onsets-cli.ts`): tests on the S1/S2 fixtures, red (16 failed on a stub) → green; replay `detected_at` checked within one interval of the real `Detector.tick` on both fixtures.
- `/contract-check` → `CONTRACTS UNCHANGED`.
- Matrix completed: 8 runs, 2026-12-03 19:37 → 23:04 UTC, none aborted. `docs/runs/MEASURE.md` committed (raw tables, decision rule applied, drop → resolve vs cap).

## Done, not verified
- `cost.sh` and `run-matrix.sh` have no automated tests. They were checked by `zsh -n`, a short smoke run (cost) and `--dry-run` (driver), then used by the real matrix.
- Replay vs live detector was checked only on fixtures; no live detector ran during the matrix.

## Not done
- Nothing from the Build list. The optional S2 × 1 at 2000 ms was not run: its trigger (1000 ms breaks cost or validity) did not occur, and it could not change the rule outcome.

## Deviations and proposals
- Proposals: none. No S2 run exceeded the 8 min cap (S2 drop → resolve 14–120 s), so no `scenario-drop-cap.md`.
- Result: decision rule fails (ELU leads `pool_used` by 1, 0, 0 intervals at 1000 ms) → "measured, not distinguishable", finer resolution dropped.
- Run 4's 14 s is not drop-driven: latency p95 was < 1 s 31 s before the drop. See MEASURE.md.
- Tests live in `apps/demo-service/scripts/measure/` because M does not own `apps/demo-service/test/`.
- Prometheus is not scraped into itself here, so the samples-appended counter is read from Prometheus `/metrics`.
- Per-run `app.log` / `recover-app.log` (57 MB) are left uncommitted on disk.
- Matrix runs 1–3 had VS Code and a VM open (load ≈ 3); recorded per run, conclusion unaffected.

## How to run it
- Matrix: `caffeinate -i apps/demo-service/scripts/measure/run-matrix.sh [--dry-run] [S1|S2:<ms> ...]` (only lgtm + Postgres up).
- One run's analysis: `npx tsx apps/demo-service/scripts/measure/onsets-cli.ts <runner-summary.json> <interval_s> --out <dir>`.
- Knobs: `OTEL_METRIC_EXPORT_INTERVAL_MS=1000 DROP_S=480 npm run scenario -w apps/demo-service -- S2`.
- Tests: `TRACEOPS_DATABASE_URL=postgres://traceops:traceops@localhost:5432/traceops npm test`.

## For the integrator
- Branch has 7 commits on top of main; `package-lock.json` untouched; nothing pushed.
- J then owns `run-scenario.ts` (M's change there is `DROP_S` + two summary fields only). J can read the measured resolve range from MEASURE.md.
- `onsets.ts` imports `state-machine.ts` and `config.ts` from `apps/traceops/src/detector/` by relative path (read-only); keep their exports (`step`, `breaches`, `OK`, `loadRuleConfig`) stable or update the import.
- The S2 gate still prints "resolution under the fault not measured" until J.
