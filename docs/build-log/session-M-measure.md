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
