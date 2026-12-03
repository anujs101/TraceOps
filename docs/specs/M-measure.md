# Spec M: onset and resolution measurement, no LLM (phase 2)

**Branch:** `session/M-measure` · **Model:** Sonnet · **Owns:** `apps/demo-service/src/otel.ts`, `apps/demo-service/scripts/measure/`, `apps/demo-service/scripts/run-scenario.ts` (the `DROP_S` env only), `apps/demo-service/package.json`, `docs/runs/`
**Starts from:** `main` after the contracts v1.8 merge. Read `docs/proposals/contracts-v1.8.md`, `docs/runs/EVAL-phase2.md` (pre-registration, read-only) and the phase 2 plan section "1. Finer resolution" (quoted in §1 below).

## 1. Goal
Answer two questions with telemetry only: no TraceOps app and no LLM.
- **(a)** At a feasible OTel export interval, does `eventloop_utilization` start measurably before `pool_used` in S2?
- **(b)** How long after the load drop does an S2 incident resolve with the fault still on? S1 must not resolve.

(a) decides whether finer resolution is ever built (v1.9). (b) checks the provisional 8-min drop cap in `scenario-db-pool.md` v1.8.

**Facts that frame (a):**
- The model sees 15 s steps (`METRIC_STEP_S`), with every p95 through `rate(...[1m])`. So the export interval alone changes nothing the model sees.
- ELU, the pool gauges and the export timer all run on demo-service's event loop. When the loop is saturated, the exports fire late, so the true lead may be under a second.

## 2. Owns
The paths above. `apps/demo-service/src/` other than `otel.ts`, the TraceOps app, the contracts and the fixtures are read-only.

## 3. Contracts
- `telemetry.md` §2: the export interval is 5 s. **The default stays 5000**: the new env only overrides it for measurement runs.
- `scenario-db-pool.md`: the load profile, cool-down and validity gate. Under v1.8 the runner's S2 gate reports `resolution under the fault not measured` until session J. M reports the gate verdict as printed, plus its own replayed resolve time (§5.3), and judges S2 validity on the v1.7 conditions. Write that split in the table.
- `detection.md` §2–§3: the rules and the state machine that the replay must reproduce.

## 4. Inputs
- **Live stack:** `docker compose -f infra/compose.yml up -d` (otel-lgtm + Postgres).
- **Raw `query_range`** against Prometheus `:9090`. Use the metric names from `telemetry.md` §3. Template strings come from `METRIC_TEMPLATES` / `renderPromql`, never typed by hand.
- **State machine:** `apps/traceops/src/detector/state-machine.ts` (pure, imported read-only by relative path), plus `RuleConfig` from `apps/traceops/config/rules.yaml`.

## 5. Build
1. **Export interval knob** (`otel.ts`): read `OTEL_METRIC_EXPORT_INTERVAL_MS`, integer ≥ 500, default 5000. Anything else is a startup error, never a silent fallback. Log the effective value once at startup.
2. **Drop duration knob** (`run-scenario.ts`): read `DROP_S`, default 60, the v1.7 behaviour. J replaces this later with drop-until-resolved. The runner also records the export interval in its summary.
3. **`scripts/measure/onsets.ts <run window> <interval_s>`**: a pure analysis module, plus a thin CLI that fetches.
   - **Series fetched** at step = the export interval:
     - raw gauges: `pool_used`, `pool_pending`, ELU, delay p99
     - quantiles at `rate[1m]` **and** `rate[10s]`: latency p95, pool wait p95, db op p95
   - **Onset:** the first sample after the deploy that is above the baseline mean + 3σ (baseline = the healthy pre-deploy period). For gauges whose baseline is 0, the onset is the first sample ≥ a fixed floor: `pool_used ≥ 5`, `pool_pending ≥ 1`. Record the rule's parameters with the output.
   - **Leads:** ELU onset − `pool_used` onset, and ELU onset − `pool_pending` onset, in seconds and in sample intervals.
   - **Sample spacing:** median, p95 and max gap between consecutive samples, in the baseline vs during saturation.
   - **Detector replay:**
     - Run `step()` over 15 s instant queries of the two rule templates, from the deploy to the end of the run.
     - Output: `detected_at`, `resolved_at` (or "not resolved"), and the time from the load drop to resolved.
     - Its `detected_at` must be within one evaluation interval of what the live detector would have produced. A test checks this on a fixture window (§6).
4. **Cost capture** (`scripts/measure/cost.sh` or a TS equivalent), sampled every 10 s during each run:
   - `/api/v1/status/tsdb` head series
   - the rate of `prometheus_tsdb_head_samples_appended_total`
   - `docker stats --no-stream traceops-lgtm-1` CPU and memory
   - demo-service process CPU (`ps`)
5. **Matrix driver** (`scripts/measure/run-matrix.sh`), modelled on `docs/runs/eval-20261119T195709Z/eval3.sh`:
   - Sequential and unattended under `caffeinate -i`. **Nothing else runs on the machine**: no TraceOps app, no IDE builds, no recording.
   - Runs:
     - S2 × 3 at 5000 ms (control)
     - S2 × 3 at 1000 ms
     - S1 × 2 at 1000 ms
     - plus S2 × 1 at 2000 ms, **only if** 1000 ms breaks the cost or validity check
   - Every run: `DROP_S=480`, the runner's own 5-min cool-down, and the healthy recovery between runs as in `eval3.sh`.
   - Per run, write `docs/runs/measure-<UTC>/<n>-<S>-<ms>/`: the runner summary, raw series JSON, onsets, replay and cost samples.
   - Record `uptime` load before every run.
6. **`docs/runs/MEASURE.md`:**
   - A raw table with one row per run: scenario, interval, gate verdict (v1.8 as printed, and v1.7 conditions), onset per signal, the two leads, sample spacing, replayed detect/resolve, drop → resolve, cost columns.
   - Then the decision rule below, applied verbatim, with its answer.
   - Then the measured drop → resolve range against the 8-min cap.

**Decision rule** (fixed in the plan; do not change it). Finer resolution is worth building only if **both** hold at a feasible interval:
- In S2, ELU leads `pool_used` by **≥ 2 sample intervals in ≥ 4/5 runs** (the three 1000 ms runs, plus any 2000 ms run).
- That interval keeps the S2 validity gate (v1.7 conditions) with `CPU_ITER=400000` unchanged.

Otherwise MEASURE.md says "measured, not distinguishable" and the item is dropped.

## 6. Acceptance (show the output)
- **`/verify` green** in all 4 workspaces with Postgres up: 0 skipped, no test count below main's.
- **Unit tests** for the analysis module, on `packages/contracts/fixtures/S1` and `S2` (step 15 s): onset, leads, spacing and replay. The replay test reproduces a detection on fixture data and shows that S1 does not resolve. Show one red→green.
- **`otel.ts`:** a test or a startup log line proves 1000 ms is applied and an invalid value fails.
- **The overnight matrix completed.** `MEASURE.md` is committed with the raw table and the decision written out.
- **`/contract-check`** → `CONTRACTS UNCHANGED`.

## 7. Out of scope
- `METRIC_STEP_S`, templates, rate ranges, fixtures, or any contract. Those are a v1.9 proposal, and only if the rule passes.
- `CPU_ITER`. If 1000 ms breaks the S2 gate, record it: no retune.
- The TraceOps app, the detector code and the follow-up (J). The UI (K).
- Any LLM call.

## 8. Stop conditions
- Anything needs a frozen file → write `docs/proposals/<topic>.md` and stop.
- The replay cannot reproduce live detection within one interval → stop and report. Never tune the replay to match.
- The measured S2 drop → resolve exceeds 8 min in any run → record it, write `docs/proposals/scenario-drop-cap.md`, and stop.
- The same approach fails twice → stop and ask.
