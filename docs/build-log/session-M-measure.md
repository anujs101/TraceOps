# Session M (measure) build log

Branch `session/M-measure`. Plan approved with changes: drop-cap check is S2 only (S1 hitting the cap is a pass); an S2 run over 8 min is recorded "not resolved within cap" and the matrix continues; the matrix aborts only on infrastructure failure. `DROP_S` < 60 is rejected. `rate[10s]` at 5000 ms is recorded as-is.

## Step 1: export-interval knob
- `apps/demo-service/src/otel.ts`: `OTEL_METRIC_EXPORT_INTERVAL_MS`, integer ≥ 500, default 5000; set-but-invalid throws at startup; effective value logged once.
- Test `scripts/measure/otel-interval.test.ts` runs the real preload under tsx (M does not own `apps/demo-service/test/`).

## Step 2: DROP_S knob
- `scripts/measure/knobs.ts`: `parseDropS` (unset 60; integer ≥ 60, else throws) and `parseExportIntervalMs` (same rule as otel.ts, used only to record the value).
- `run-scenario.ts`: `DROP_S` from env; summary file gains `otel_export_interval_ms` and `drop_s`. Nothing else changed. Dry run: `DROP_S=30` fails at startup, `DROP_S=480` passes.

## Step 3: onsets + detector replay
- `scripts/measure/onsets.ts` (pure: `toSamples`, `onset`, `leads`, `spacing`, `replay`), `onsets-cli.ts <runner-summary.json> <interval_s>` (fetch + analyse; writes `series.json`, `analysis.json`).
- Red → green: tests written first against a stub: 16 failed (`not implemented`); after the implementation: 3 files, 34 passed, `tsc --noEmit` clean.
- Replay imports `step`/`breaches` from `apps/traceops/src/detector/state-machine.ts` by relative path (read-only). Test drives the REAL `Detector.tick` (injected `evaluate` from the S1/S2 fixtures, stub incident store) and checks replay `detected_at` is within one 15 s interval of the Detector's `detectedAt`, for both fixtures.
- Decisions: `lead_s = pool onset − ELU onset` (positive = ELU first), plus the spec's literal `ELU − other` as `elu_minus_other_s`. Replay uses `query_range` at step 15 s (same evaluation instants as one instant query per tick). Spacing uses the raw ELU samples (range selector), since `query_range` returns a regular grid. Fixtures end ~80 s after the drop, so a resolve can only be tested on a synthetic sample array (pure function input, not a Prometheus mock).
- CLI smoke-tested against the live (empty) Prometheus: all queries parse; onsets report "no baseline" as expected.

## Step 4: cost capture
- `scripts/measure/cost.sh <out.jsonl> [interval_s]`: JSONL every 10 s: head series, samples appended, lgtm CPU/mem, demo-service CPU/RSS.
- Finding: this stack does not scrape Prometheus' own metrics, so `prometheus_tsdb_head_samples_appended_total` is not queryable through `/api/v1/query`. It is read from Prometheus' own `/metrics` endpoint instead (same counter); the rate is derived from consecutive lines. Smoke-tested: 2 lines in 8 s at a 3 s interval; `zsh -n` clean.

## Step 5: matrix driver
- `scripts/measure/run-matrix.sh [--dry-run] [S1|S2:<ms> ...]`. Default 8 runs: S2:5000 ×3, S2:1000 ×3, S1:1000 ×2; the optional S2:2000 is run explicitly (`MEASURE_DIR` + `START_N` to append into the same dir). Per run it writes `docs/runs/measure-<UTC>/<n>-<S>-<ms>/` with summary, app log, scenario output, cost, series, analysis, gate (v1.8 as printed + v1.7 conditions) and meta (with `uptime`).
- Aborts only on infrastructure: not exactly lgtm + Postgres up, Prometheus unreachable, :4000/:8080 busy, runner produced no summary. S2 not resolved within 480 s and S1 outcomes are logged and the matrix continues.
- Recovery between runs: healthy FAULT=none instance at 6 rps for 120 s (`RECOVER_S`), then stopped; the runner's own 5 min cool-down follows in the next run. No TraceOps app, so no wait-resolve.
- Verified: `zsh -n`, and `--dry-run` of two runs (stub summaries, directory layout, no live calls). The live path is exercised only by the matrix itself.
- Note: machine load average was ~5 during step 5 (other work is running); the matrix needs it quiet.

## Phase B: matrix (run 2026-12-03 19:37 → 23:04 UTC, 8 runs, none aborted)
- Started on "start matrix" with `caffeinate -i run-matrix.sh`; VS Code and a macOS VM were open (load ≈ 3 for runs 1–3), recorded per run.
- Result: ELU leads `pool_used` by 1, 0, 0 intervals at 1000 ms (control 0, 0, 0) → decision rule fails → "measured, not distinguishable". The optional S2:2000 run was not triggered (cost and v1.7 validity fine) and could not change the outcome.
- S2 drop → resolve: 104, 104, 105, 14, 120, 119 s (cap 480 s, none exceeded, so no drop-cap proposal). Run 4's 14 s is not drop-driven: latency p95 fell below 1.0 s 31 s before the drop under full load. S1 did not resolve in either run.
- Committed `docs/runs/MEASURE.md` and the run data except each run's `app.log` / `recover-app.log` (57 MB total, left on disk).

## Review fixes (fix/M-measure, main session, 2026-12-04)
contract-guardian: MERGE OK (1 should-fix). /code-review: 1 important, 7 nits. Fixed:
- [important] `run-matrix.sh` rejects export ms that are not a positive multiple of 1000 (the analysis step is integer seconds, so 1500 would have mis-counted lead intervals). The committed matrix used 5000/1000 only: results unaffected.
- `run-scenario.ts` parses `OTEL_METRIC_EXPORT_INTERVAL_MS` at startup, so `--dry-run` rejects a bad value too.
- `onsets-cli.ts` `rate10s` throws if a template has no `[1m]` to narrow, instead of silently returning the 1m query.
- `run-matrix.sh` warns in matrix.log when a resolve comes < 60 s after the drop (healthy streak began before it: run 4's case) and when the recovery instance never answers `/healthz`; the summary lists use zsh `(N)` globs instead of `ls` under null_glob.
Not fixed, recorded in `docs/known-gaps.md` (after the M merge): the hand-typed raw ELU selector, cross-workspace imports of traceops detector code, spacing over merged series, synthetic `Sample[]` replay inputs, the duplicated export-interval parser.
