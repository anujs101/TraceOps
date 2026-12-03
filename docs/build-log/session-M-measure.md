# Session M (measure) build log

Branch `session/M-measure`. Plan approved with changes: drop-cap check is S2 only (S1 hitting the cap is a pass); an S2 run over 8 min is recorded "not resolved within cap" and the matrix continues; the matrix aborts only on infrastructure failure. `DROP_S` < 60 is rejected. `rate[10s]` at 5000 ms is recorded as-is.

## Step 1: export-interval knob
- `apps/demo-service/src/otel.ts`: `OTEL_METRIC_EXPORT_INTERVAL_MS`, integer ≥ 500, default 5000; set-but-invalid throws at startup; effective value logged once.
- Test `scripts/measure/otel-interval.test.ts` runs the real preload under tsx (M does not own `apps/demo-service/test/`).
