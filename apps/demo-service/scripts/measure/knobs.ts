/** Env knobs for measurement runs (spec M). Strict: set-but-invalid throws, never falls back. */

/** DROP_S: seconds of the 6 rps drop phase. Unset → 60 (the v1.7 behaviour); integer ≥ 60 (scenario-db-pool.md). */
export function parseDropS(raw: string | undefined): number {
  if (raw === undefined) return 60;
  if (!/^\d+$/.test(raw) || Number(raw) < 60) throw new Error(`invalid DROP_S ${JSON.stringify(raw)}: expected an integer >= 60`);
  return Number(raw);
}

/** Same rule as src/otel.ts: unset → 5000; integer ≥ 500. Used only to record the value in the run summary. */
export function parseExportIntervalMs(raw: string | undefined): number {
  if (raw === undefined) return 5000;
  if (!/^\d+$/.test(raw) || Number(raw) < 500) throw new Error(`invalid OTEL_METRIC_EXPORT_INTERVAL_MS ${JSON.stringify(raw)}: expected an integer >= 500`);
  return Number(raw);
}
