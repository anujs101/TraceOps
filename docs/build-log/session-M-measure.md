# Session M (measure) build log

Branch `session/M-measure`. Plan approved with changes: drop-cap check is S2 only (S1 hitting the cap is a pass); an S2 run over 8 min is recorded "not resolved within cap" and the matrix continues; the matrix aborts only on infrastructure failure. `DROP_S` < 60 is rejected. `rate[10s]` at 5000 ms is recorded as-is.

## Step 1: export-interval knob
- `apps/demo-service/src/otel.ts`: `OTEL_METRIC_EXPORT_INTERVAL_MS`, integer ≥ 500, default 5000; set-but-invalid throws at startup; effective value logged once.
- Test `scripts/measure/otel-interval.test.ts` runs the real preload under tsx (M does not own `apps/demo-service/test/`).

## Step 2: DROP_S knob
- `scripts/measure/knobs.ts`: `parseDropS` (unset 60; integer ≥ 60, else throws) and `parseExportIntervalMs` (same rule as otel.ts, used only to record the value).
- `run-scenario.ts`: `DROP_S` from env; summary file gains `otel_export_interval_ms` and `drop_s`. Nothing else changed. Dry run: `DROP_S=30` fails at startup, `DROP_S=480` passes.
