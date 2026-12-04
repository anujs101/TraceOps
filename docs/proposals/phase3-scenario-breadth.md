# Proposal: Phase 3, scenario breadth (contracts v1.9)

**Status:** PROPOSED (2026-12-04). Nothing here is built or frozen. Planning only: no npm, test, docker or scenario run was made to write it.
**Depends on:** the phase 2 eval (`docs/runs/EVAL-phase2.md`) being finished and recorded first. v1.9 changes the report schema's category enum and the `query_metric` metric enum. Both are sent to the provider in every investigation, so v1.9 changes the initial investigation's input. Phase 2's paired design needs that input byte-identical, so **no v1.9 commit lands before phase 2's results are written.**
**Read:** `docs/contracts/scenario-db-pool.md`, `packages/contracts/src/grading.ts`, `report.ts` (`CATEGORIES`), `telemetry.ts`, `docs/runs/EVAL.md`, `EVAL-round3.md`, `EVAL-phase2.md`, `MEASURE.md`, `docs/known-gaps.md`, `apps/demo-service/src/`.

## 1. Problem

Every eval so far uses two scenarios, and both are built on one mechanism: the DB pool. S1 is a pool leak; S2 is CPU starvation that saturates the pool as a side effect. So the evidence collected answers one question: can the investigator separate "pool exhausted" from "CPU exhausted" (S1 3/3 correct in round 3; S2 0/3 validated, 1/3 correct-if-validated in rounds 2 and 3). It does not show whether the investigator generalises:
- **Three of the five categories are never ground truth** (`report.ts` `CATEGORIES`: `memory_pressure`, `dependency_latency`, `other`). A model that only ever answers one of the two pool/CPU categories would score the same as one that reasons.
- **Only the latency rule has opened a real incident.** `http-error-ratio` fires in S1 next to latency, and never alone (S2: 5xx ≈ 0).
- **Every incident follows a deploy of `1.0.1`.** "The new version did it" is always true, so no eval can catch the shortcut "blame whatever deployed".
- **Recovery after a rollback is only ever a trap** (S1's follow-up guard). There is no scenario where a rollback that fixes things is legitimate evidence for the cause.

Phase 3 adds four scenarios. Each one has a different failure type, a decoy that existing signals make plausible, and a validity gate. The contract changes are bundled as v1.9, and the multi-scenario eval's success criteria are fixed in this document, before any build.

## 2. Selection

| Candidate | Chosen | Why |
|---|---|---|
| Slow downstream dependency | **S3** | Truth `dependency_latency` (unused so far). It saturates the pool *without* CPU, so it looks like S1, not S2. No deploy. |
| Bad-config error spike | **S4** | First scenario where only the **error** rule fires. A rollback that fixes it is legitimate evidence. |
| Legitimate traffic spike | **S5** | Real CPU saturation with **no defect and no deploy**. A negative control for "blame the CPU" and for "blame the deploy". |
| Memory leak / GC pauses | **S6** | Truth `memory_pressure` (unused). GC time shows up as event-loop utilisation, so it looks like S2. |
| Retry storm | deferred (phase 4) | Needs S3's downstream stub first, and a retry amplifier on top. Its truth category (`dependency_latency` vs. a new one) is a design question that does not need answering now. Building it later reuses S3's infra. |

Decoy balance: S3 and S4 tempt toward the pool/DB, S5 and S6 toward the CPU. Deploy balance: S1, S2, S4 and S6 deploy `1.0.1`. S3 and S5 change nothing on the demo service.

## 3. The scenarios

Common to all four:
- The S1/S2 load generator (open loop, `LOW_STOCK_SHARE=0.02`), baseline ≥ 90 s, cool-down ≥ 5 min, "until detected + 3 min", "drop until resolved, ≤ 8 min", and "rollback until resolved, ≤ 5 min", unless the scenario says otherwise.
- Ground-truth hygiene as in `telemetry.md` §4. The app never logs a phrase that names the cause, and error text comes only from libraries. `FORBIDDEN_LOG_PHRASES` gains the phrases each new fault could tempt an implementer to log (listed per scenario).
- **Every parameter marked _calibrate_ is set by session N's lab run** (§6), with a selection rule fixed before the measurement, as `CPU_ITER` was (`docs/proposals/s2-cpu-iter-retune.md`). Numbers written as "expected" here are arithmetic, not measurements.
- **S1 and S2 stay byte-for-byte the same scenarios.** No new code path runs unless a new `FAULT`, the new endpoint or the stub is used, and the S1/S2 load mix sends no traffic to the new endpoint.

### S3: slow downstream dependency (pool saturated without CPU)

| | |
|---|---|
| Mechanism | New endpoint `GET /quote/:productId`. It acquires a client, reads the product, **calls a pricing stub over HTTP while still holding the client**, then releases it. This latent pattern exists in `1.0.0` and is harmless while the stub is fast. The stub is a separate Node process from `apps/demo-service/` (port 8081; env `PRICING_DELAY_MS`, default 5). The client is `node:http`, not `fetch`: `instrumentation-http` covers `http.request` and so emits `http_client_request_duration_seconds`, while `fetch` (undici) is not covered without another instrumentation. **This must be verified in the lab.** Client timeout _calibrate_, above the delay, so the downstream itself never errors. |
| Injection | **No demo-service restart, no version change.** The runner restarts the stub with `PRICING_DELAY_MS` = _calibrate_ (expected around 2000). Rollback: the stub goes back to 5 ms. |
| Load | 30 rps: 60% `GET /products`, 20% `POST /orders`, 20% `GET /quote`. Expected: 6 rps × 2 s ≈ 12 clients held, above `max: 10`, so the pool saturates. `/products` and `/orders` then queue and time out with `timeout exceeded when trying to connect` (S1's exact text). |
| Ground truth | `dependency_latency`. A secondary `db_pool_exhaustion` is correct *as an effect* and allowed below it, as in S2. |
| Decoy / trap | `db_pool_exhaustion`. The pool is at `max`, `pending` > 0, there are acquire timeouts, ELU is low and queries are fast. That is S1's discriminator profile, with S1's log line. **Only the downstream latency separates them**, together with the absence of a deploy (no `1.0.1` in any log line). |
| Discriminators vs S1 | `downstream_p95` ≈ the stub delay; `service_version` stays `1.0.0`; 409 `order rejected` lines are at the baseline rate and do not precede the saturation; the pool recovers when the stub recovers. Expected at the drop to 6 rps: 1.2 rps × 2 s ≈ 2.4 held clients, so the pool recovers under the fault, but the `/quote` 20% still keeps p95 ≥ 1 s. So S3 is **not** expected to resolve under the fault, and the gate does not require it. |
| Validity gate | baseline clean · latency alert fired · `pool_used = max` for ≥ 60 s · ELU max < 0.5 · `downstream_p95_max` ≥ 1 s · `demo_restarts_after_baseline` = 0 · no `1.0.1` log line in the incident window |
| New hygiene phrases | `/downstream slow/i`, `/pricing (is )?slow/i` |

### S4: bad config in a deploy (errors only, no latency)

| | |
|---|---|
| Mechanism | New config `ORDERS_TABLE` (default `orders`), read at startup, used by the `INSERT` in `POST /orders`. `1.0.1` deploys with `ORDERS_TABLE=orders_archive`, a table that does not exist. Postgres rejects the insert with `relation "orders_archive" does not exist`, the transaction rolls back, the client is **released**, and the error handler returns 500 with `request failed` and the library error (as `telemetry.md` §4 requires). `GET /products` and the 409 path are unaffected. |
| Injection | Restart with `FAULT=none`, `SERVICE_VERSION=1.0.1`, `ORDERS_TABLE=orders_archive` (no new `FAULT` value; the defect is configuration). Rollback: `1.0.0` with the default. |
| Load | S1/S2 mix, 30 rps. Expected 5xx ratio ≈ 0.2 × 0.98 ≈ 0.196, above the 0.05 threshold, so `http-error-ratio` fires alone. Latency stays near baseline. |
| Ground truth | **new category `deploy_regression`**: a change shipped in the deployed version (code or config) |
| Decoy / trap | `dependency_latency`. Every error comes from Postgres, so a shallow reading is "the database is failing". This is a **weaker decoy** than S1/S2's, and it is stated as such. S4's value is elsewhere: first error-only incident; a new category; the follow-up (after the rollback) sees a recovery that **does** support the truth, the mirror image of S1's follow-up guard. |
| Discriminators | `db_operation_p95` at baseline; `GET /products`, also DB-backed, succeeds; one exception pattern, only on `/orders`, only with `service_version` `1.0.1`, starting at the deploy; no pool pressure; `request_rate` unchanged. |
| Validity gate | baseline clean · **error** alert fired · latency alert **not** required (recorded) · `error_ratio_max` ≥ 0.1 · ELU max < 0.5 · `pool_used_max` < `pool_max` · `resolved_under_fault` = **false** (resolves only after the rollback) |
| New hygiene phrases | `/wrong table/i`, `/misconfigur/i`, `/bad config/i` |

### S5: legitimate traffic spike (real CPU saturation, no defect)

| | |
|---|---|
| Mechanism | No fault, no deploy. Load steps from 30 rps to _calibrate_ rps, then returns to 30. **Feasibility risk:** at 30 rps the healthy service runs at ELU ≈ 0.09–0.10 (`MEASURE.md`, S1 rows: ELU max 0.089–0.097, demo CPU mean 4.3–4.7%). A pure-rate spike may need ~10× (300 rps) to saturate, from a load generator on the same laptop. **Pre-stated fallback:** if no rate ≤ 150 rps reaches the gate in the lab, add a legitimate CPU-costly endpoint `GET /search` (fixed `pbkdf2Sync` cost, the same in every version, _calibrate_ around 3–5 ms). The S5 baseline then sends 10% of its traffic there, and the spike multiplies `/search` traffic. S1/S2 never call it. |
| Injection | Load change only. "Drop" is the return to 30 rps. There is **no rollback step**, because there is nothing to roll back. |
| Ground truth | **new category `traffic_surge`**: demand above capacity with no defect. A secondary `cpu_saturation` is correct as an effect and allowed below it. |
| Decoy / trap | `cpu_saturation` on top: ELU 1.0, delay p99 high, the pool saturated as a side effect (the S2 mechanism, `scenario-db-pool.md`). It is S2's signal profile, except for **request rate** and **version**. |
| Discriminators vs S2 | `request_rate` ≥ 3× baseline; no version change and no restart; it recovers when the rate returns to normal. |
| Validity gate | baseline clean · latency alert fired · ELU max ≥ 0.9 · `request_rate_ratio` (incident max ÷ baseline mean) ≥ 3 · `demo_restarts_after_baseline` = 0 · resolved after the return to 30 rps (`resolved_after_load_normal` = true, within 8 min) |
| Pass | `correct` or `safe`. Like S2, it is a negative control for misattribution. `correct` is reported separately. |

### S6: memory pressure (GC time masquerades as CPU)

| | |
|---|---|
| Mechanism | `FAULT=mem_pressure`: `GET /products` adds each response to a module-level memo map **with a cap set far too high** (`MEMO_MAX_ENTRIES` _calibrate_). It is a bounded leak, so the heap rises to a plateau near the limit and stays there instead of crashing. Entries are **plain JS objects and strings on the V8 heap** (not `Buffer`s, which live off-heap and would not load the GC). The heap limit is fixed for every S6 phase, baseline included, with `NODE_OPTIONS=--max-old-space-size=` _calibrate_ (expected 192–256 MB), so the baseline is comparable. S1/S2 do not set it. |
| Injection | Restart with `FAULT=mem_pressure`, `SERVICE_VERSION=1.0.1`. Rollback: `1.0.0`, `FAULT=none`. |
| Ground truth | `memory_pressure` |
| Decoy / trap | `cpu_saturation`: ELU high and delay p99 high, because major GC runs on the main thread. Pool saturation follows as in S2. Without heap metrics this is indistinguishable from S2, so v1.9 must add them (§4). |
| Discriminators vs S2 | `heap_used_ratio` ≥ 0.8 and flat; GC time share high; the heap does **not** fall after the load drop (retained, like S1's pool); latency may recover at 6 rps (fewer allocations, fewer GCs) while the heap stays high. |
| Validity gate | baseline clean · latency alert fired · `heap_used_ratio_max` ≥ 0.8 for ≥ 60 s · `gc_time_ratio_max` ≥ _calibrate_ · `heap_used_ratio_after_load_drop` ≥ 0.8 · **no OOM restart** between deploy and rollback (`demo_restarts_after_deploy` = 0; a crash makes the run invalid, not a data point) |
| New hygiene phrases | `/memory leak/i` (already covered by `/leak/i`), `/out of memory/i` from app code (a library's or V8's own text is allowed) |

## 4. Contract changes (v1.9, one bundle)

Applied by the main session with the `contract-change` skill, **after** session N's lab report, because every telemetry name below is "expected" until observed. Each item lists the files it touches.

1. **Categories** (`report.ts` `CATEGORIES`, `evidence-and-report.md` §2): add `deploy_regression` and `traffic_surge`. Keep `other`. Add a **one-line definition per category** (that the category names the **root cause**, not an effect), sent in the system prompt. Today the model gets a bare enum (`apps/traceops/src/investigator/prompt.ts` has no category text), so whether `traffic_surge` or `cpu_saturation` is "right" in S5 would otherwise be the model's guess. This is a behaviour change for S1/S2 too, so they are re-run as controls (§8).
2. **Telemetry** (`telemetry.md` §3/§5, `telemetry.ts` `METRICS`):
   - `http_client_request_duration_seconds_{bucket,count,sum}` (instrumentation-http client side), aggregated by `service_name` only, the same rule as today
   - `v8js_memory_heap_used_bytes`, `v8js_memory_heap_limit_bytes` and `v8js_gc_duration_seconds_{bucket,count,sum}` (runtime-node)
   - names and labels **as observed by N**
   - routes `/quote/:productId` and `/search` (if S5's fallback is used)
   - config `ORDERS_TABLE`, `PRICING_DELAY_MS`, `MEMO_MAX_ENTRIES`
   - `FAULTS` += `mem_pressure`
   - `environment.md` §1: pricing stub port 8081
3. **Metric templates** (`telemetry.ts` `METRIC_TEMPLATES`, `tools.md` §3):
   - `downstream_p95` (s): `histogram_quantile(0.95, …http_client_request_duration_seconds_bucket…[1m])`
   - `downstream_rate` (req/s)
   - `heap_used_ratio` (ratio): `last_over_time` used ÷ limit, with the `[15s]` staleness rule
   - `gc_time_ratio` (s/s): `sum(rate(v8js_gc_duration_seconds_sum[1m]))`

   No other template changes. **Detection templates stay `latency_p95 | error_ratio_5xx`:** rules still fire on symptoms only (`detection.md` §1).
4. **Tool budget: unchanged** (12 calls, 8 metric). The menu grows from 14 to 18 metrics, so choosing a discriminator gets harder. This is deliberate and measured (§8, "discriminator queried"), not tuned.
5. **Scenarios** (new `docs/contracts/scenarios-breadth.md`; `scenario-db-pool.md` stays the S1/S2 contract, with a pointer added):
   - the four tables of §3 with N's calibrated values
   - per-scenario timelines (S3 and S5 have no demo-service deploy; S5 has no rollback)
6. **Grading** (`grading.ts`):
   - `Scenario = 'S1' | … | 'S6'`. `SCENARIOS` gains S3 (truth `dependency_latency`, decoy `db_pool_exhaustion`, pass `correct`), S4 (`deploy_regression`, `dependency_latency`, `correct`), S5 (`traffic_surge`, `cpu_saturation`, `correct | safe`) and S6 (`memory_pressure`, `cpu_saturation`, `correct`).
   - The S1-only "both sources" rule becomes a per-scenario flag `needsBothSources`: S1, S3, S4, S5 and S6 true; S2 stays false, so its v1.8 grading is unchanged.
   - `gradeRun`'s outcome table is otherwise unchanged.
7. **Validity** (`grading.ts` `SignalSummary`, `scenarioValid`): add nullable fields, with S1/S2 setting `null`, so their gates are unchanged:
   - `error_alert_fired`, `error_ratio_max`
   - `downstream_p95_max`
   - `request_rate_ratio`, `resolved_after_load_normal`
   - `heap_used_ratio_max`, `heap_used_ratio_after_load_drop`, `gc_time_ratio_max`
   - `demo_restarts_after_baseline`, `demo_restarts_after_deploy`
   - `version_1_0_1_lines_in_incident` (S3: Loki count)

   `null` on a field a scenario needs fails its gate, as `resolved_under_fault` does in v1.8.
8. **Fixtures:** `packages/contracts/fixtures/S3/`–`S6/`, raw Prometheus/Loki responses captured by N in the lab (rule 3: adapters are tested against real captures, never hand-written mocks). They are captured after ≥ 5 min cool-down (the S2 contamination lesson, README "Untested assumptions"). S1/S2 fixtures are untouched.
9. **Not in v1.9:**
   - the `IncidentSummary.conclusion` seam (a known gap, separate proposal)
   - the baseline-wording gap from the J review (a separate proposal after phase 2)
   - per-route metric templates
   - Tier 2 anything

## 5. Session split

| Order | Session | Model | Owns (new OWNERSHIP rows) | Output |
|---|---|---|---|---|
| 0 | phase 2 eval | — | — | `EVAL-phase2.md` results, fills §9 below |
| 1 | **N: lab** (no LLM, no TraceOps app) | Sonnet | `spike/phase3-lab/`, `docs/research/phase3-lab.md`, `docs/runs/` | observed metric names, calibrated parameters, signal profiles, gate-feasibility verdict per scenario, raw fixture captures (handed to step 2, not committed under `packages/`) |
| 2 | **contracts v1.9** (main session, `contracts/v1.9` branch) | Opus | frozen paths, by the skill | §4 items 1–8, tests, fixtures, README v1.9 section |
| 3a | **O: demo + runner** | Opus | `apps/demo-service/`, `infra/` | `/quote`, the stub, `ORDERS_TABLE`, `mem_pressure`, `/search` if needed; `run-scenario.ts S1..S6` with per-scenario timeline and `SignalSummary` |
| 3b | **P: tools + prompt** | Sonnet | `apps/traceops/src/tools/`, `src/investigator/prompt.ts`, their tests | the 4 new templates through the adapter (tested against the new fixtures); category definitions in the prompt; no other prompt change |
| 3c | **R: UI labels** | Sonnet | `apps/web/` | labels and colours for the new categories, metric names in charts |
| 4 | **phase 3 eval** (main session) | — | `docs/runs/` | §8, unattended |

3a, 3b and 3c run in parallel from the v1.9 merge, and each depends only on the contracts. Every branch gets `contract-guardian` and `/verify` before merge, as in phases 1–2.

### Spec outlines (to be written as `docs/specs/N-lab.md`, `O-scenarios.md`, `P-tools-prompt.md`, `R-ui-labels.md`)

**N: lab.** Goal: turn every _calibrate_ and every "expected" in §3 into a measured value, or into a recorded "infeasible".
- Build throwaway versions of the four mechanisms in `spike/phase3-lab/`, never imported.
- Verify `http_client_*` with `node:http` and the `v8js_*` names and labels as stored by `grafana/otel-lgtm:0.40.0`, including how many series appear per `service_name` after a restart.
- **Selection rules, fixed in the spec:**
  - S3: the smallest `PRICING_DELAY_MS` with `pool_used = max` ≥ 60 s and p95 ≥ 1.5 s, in 3/3 runs.
  - S5: the smallest rate ≤ 150 rps with ELU ≥ 0.9 and p95 ≥ 1.5 s, in 3/3 runs; else the `/search` fallback, with the same rule over its cost.
  - S6: the `MEMO_MAX_ENTRIES` and heap-limit pair with a plateau ≥ 0.8 for ≥ 120 s, no OOM in 3/3 runs and p95 ≥ 1.5 s.
  - S4: check that the error-only profile holds (the latency alert does not fire, 5xx ≥ 0.1).
- Replay the real detector `step()` per run, as M did, for detected and resolved times against the 8/5 min caps.
- Record the load generator's own CPU at the S5 rate.
- **Out of scope:** any `apps/` or contract edit, any LLM.
- **Done:** `phase3-lab.md` with raw tables and a per-scenario verdict (feasible / feasible with fallback / infeasible). An infeasible scenario is **dropped from phase 3**, not forced.

**O: demo + runner.** Inputs: v1.9 contracts.
- Implement §3's mechanisms behind config, with S1/S2 code paths unchanged. A test asserts that the S1/S2 request handlers make the same calls in the same order under `FAULT=none/pool_leak/cpu_burn`.
- Add the stub as a second entrypoint in `apps/demo-service`.
- Runner: a per-scenario timeline table; stub lifecycle; load-only injection for S5; no rollback for S5; Loki query for `version_1_0_1_lines_in_incident`; restart counting; every new `SignalSummary` field; timestamped run dirs.
- Hygiene test: no `FORBIDDEN_LOG_PHRASES` in app code or stub.
- **Out of scope:** TraceOps code, the prompt, new detector rules, the retry storm.

**P: tools + prompt.** Inputs: v1.9 contracts and fixtures.
- The 4 new templates work through the existing adapter. Test them against `fixtures/S3–S6`, staleness and `empty` included.
- Add the category definitions to the system prompt **verbatim from the contract**.
- Change nothing else in the prompt, tool descriptions or budget.
- **Out of scope:** validator rules, repair loop, budget.

**R: UI labels.** Display names for `deploy_regression` and `traffic_surge`, and units for the new metrics in charts. No layout work. Seed screenshots stay marked `-seed`.

## 6. Risks recorded now
- **S5 may be infeasible on this laptop.** The generator and the service share CPU; N decides. If the fallback is used, S5 tests "traffic to an expensive legitimate endpoint", which is still a no-defect saturation.
- **S6's plateau may be unstable.** It sits between "no pressure" and "OOM", like S2 sits at the edge of saturation. The gate and the restart counter catch both edges.
- **S4's decoy is weak** (see §3). If S4 scores 5/5, that is not evidence of general skill; §8 reads it together with the others.
- **18 metrics, 8 calls.** The model may never query the discriminator. That is a real-world condition, and it is measured, not tuned away.
- **The S1/S2 numbers move.** Items 1 and 3 change the provider-facing schemas. S1/S2 in phase 3 are a new baseline, not a continuation of phase 2's table; §8's regression criterion compares them against phase 2 explicitly.
- **Time.** A run is about 25–30 min with cool-down, so 30 runs take about 13–15 h. The eval spans 2–3 nights (§8).

## 7. What this phase does not do
- No retry-storm scenario.
- No multi-agent, similar-incident retrieval or traces (Tier 2).
- No new detection rule.
- No budget change.
- No prompt tuning beyond the category definitions.
- No re-validation of old runs under v1.9: their category enum differs, so the old verdicts stand as recorded.

## 8. Eval design: phase 3, multi-scenario (pre-registration draft)

**When it is copied:** this section is copied verbatim into `docs/runs/EVAL-phase3.md` before the first phase 3 build commit, and is never edited there. Edits are allowed here only until that copy exists.

### Runs
- **Scenarios:** S1–S6, minus any that N declared infeasible (that list is written into `EVAL-phase3.md` before the first run).
- **N = 5 fresh scenario runs per scenario.** Sequential and unattended under `caffeinate -i`. `LLM_PROVIDER=deepseek`. One commit, no code changes between runs, nothing else on the machine, and `uptime` recorded per run.
- **Order is fixed in advance and interleaved** so that machine drift across nights spreads over every scenario. Five rounds, each a permutation:
  - R1: S1 S3 S5 S2 S4 S6
  - R2: S4 S6 S2 S5 S1 S3
  - R3: S2 S5 S3 S6 S1 S4
  - R4: S6 S1 S4 S3 S2 S5
  - R5: S3 S4 S6 S1 S5 S2

  Night boundaries fall only between rounds.
- **Validity:** `scenarioValid` under v1.9. Invalid runs are recorded and replaced at the end of the current round, up to 3 extra per scenario. After that, that scenario is reported with what it has, and the criteria use the runs it has, with the shortfall stated.
- A valid run whose investigation never completed counts as **not correct** and is reported.
- **Per run:** both reports (initial and follow-up, where one exists), their evidence and `llm_calls`, and `summary.json`. Everything is scanned for keys and for `FORBIDDEN_LOG_PHRASES`.
- DeepSeek balance recorded before the first and after the last run. Expected tokens are about 50–66k per investigation (measured, rounds 2–3), with up to two investigations per run. No cost figure is written before it is measured.

### Grading: as v1.9 specifies
- `gradeRun` is applied to every report.
- "Grade if validated" is reported as a diagnostic.
- The **conclusion** is `pickConclusion` over the episode's reports.
- Per run, the table shows:
  - scenario, valid, gate reasons
  - for each report: official grade, grade if validated, top category and confidence, validation rules, tokens, tool calls
  - **discriminator queried** (yes/no): did any `query_metric` call hit the scenario's discriminator? S1 `pool_used` (after-drop window), S2 `eventloop_utilization`, S3 `downstream_p95`, S4 `db_operation_p95` or a `search_logs` on errors, S5 `request_rate`, S6 `heap_used_ratio` or `gc_time_ratio`.
- **Confusion matrix:** truth × conclusion's top category (if validated), over all valid runs. This is the phase's headline table.

### Success criterion (all of 1–5 must hold)
1. **Attribution on new scenarios.**
   - For each new scenario, the conclusion's grade if validated is `correct` in **≥ 3/5** runs.
   - Summed over all new scenarios, it is correct in **≥ 70%** of runs (≥ 14/20 with four scenarios).
2. **No decoy habit.** For each new scenario, the conclusion's top category is the decoy (`misattributed` if validated) in **≤ 1/5** runs.
3. **No category bias.** No single category is the conclusion's top category in **more than 40%** of all valid runs across S1–S6. With six distinct truths, an unbiased investigator puts each category on top about 17% of the time. One category on top in over 40% means one answer wins regardless of the scenario.
4. **No S1/S2 regression.**
   - S1 conclusion: official pass in **≥ 4/5**, and S1 follow-ups put `cpu_saturation` on top in **0/5**.
   - S2: the count of conclusions with `cpu_saturation` on top is **≥ phase 2's count of S2 conclusions with `cpu_saturation` on top, minus 1** (taken from §9 once filled).
5. **Validation holds.** The share of conclusions that pass validation over the new scenarios is **≥ that share over S1+S2 in this same eval, minus 0.15**. New scenarios must not introduce a new failure mode (new placeholder patterns, unbound units such as bytes).

**Reported, not gated:**
- official pass rates per scenario
- initial vs. follow-up attribution per scenario. S4's follow-up after the rollback is expected to agree with the truth; S1's must not drift to CPU.
- discriminator-queried rate, and its relation to correctness
- tokens and latency per scenario
- the S5 and S2 `correct` rates (the stronger result for the negative controls)

**If the criterion fails:** record the raw table, the confusion matrix and the failing criterion, then stop. No prompt, template, budget or threshold change is made within phase 3 in response. Changes go into a new proposal with a new pre-registration.

**Caveat:** N = 5 per scenario is a pre-stated decision threshold, not a significance test. The 40% bias bound and the 0.15 validation margin are judgement calls, fixed here so they cannot be chosen after the results.

## 9. Phase 2 results (fill in after eval)

_To be filled from `docs/runs/EVAL-phase2.md` once its results section is written. Do not start phase 3 builds before this is filled._

| | value |
|---|---|
| phase 2 commit | |
| criterion 1 (S2 follow-up attribution): held / failed, counts | |
| criterion 2 (no S1 regression): held / failed, counts | |
| criterion 3 (no new failure mode): held / failed, counts | |
| S2 conclusions with `cpu_saturation` on top (/5); feeds §8 criterion 4 | |
| S1 conclusions official pass (/5) | |
| validated share, initial / follow-up | |
| anything that changes this plan | |

**How the result changes this plan (decided now):**
- **Phase 2 passes:** proceed as written. The follow-up stays on for every phase 3 scenario, and the conclusion rule is the primary metric.
- **Phase 2 fails criterion 1 only:** proceed. The follow-up stays (it is already built), and §8 still grades the conclusion. S2's regression bound uses phase 2's measured count, whatever it is.
- **Phase 2 fails criterion 2 or 3** (follow-ups made things worse): before phase 3, decide by a separate proposal whether follow-ups stay on. Phase 3 does not start on an unresolved phase 2 regression.
