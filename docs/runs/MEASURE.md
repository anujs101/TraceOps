# MEASURE: onset and resolution measurement (spec M, no LLM)

Run `docs/runs/measure-20261203T193702Z/` (UTC 2026-12-03 19:37 → 23:04, 3 h 27 min, branch `session/M-measure` at `9bac0ab`). Telemetry only: lgtm + Postgres up, no TraceOps app, no LLM, `caffeinate -i`, `DROP_S=480`, each run on the runner's own 5 min cool-down plus 120 s of healthy recovery. All 8 runs completed; nothing aborted.

**Answers**
- (a) **Measured, not distinguishable.** At 1000 ms, ELU leads `pool_used` by 1, 0 and 0 sample intervals. The decision rule fails, so the finer-resolution item is dropped (see "Decision rule").
- (b) **S2 resolves 104–120 s after the load drop with the fault still on, in 5 of 6 runs; the sixth resolved 14 s after the drop but had recovered under full load before it.** No S2 run came near the 8 min cap. S1 never resolved, in both runs.

Time columns are seconds after the deploy (`tDeploy`) unless stated. "Onset" is the rule from spec §5.3: the first sample at/after the deploy above baseline mean + 3σ (ELU, delay, quantiles), or ≥ a fixed floor (`pool_used ≥ 5`, `pool_pending ≥ 1`). Leads are `pool onset − ELU onset` (positive = ELU first) in sample intervals and seconds. Raw per-run files are in each run directory (`summary.json`, `series.json`, `analysis.json`, `gate.json`, `cost.jsonl`, `meta.json`).

## Raw table

### Gate verdicts and machine load
Gate v1.8 is the runner's `scenarioValid` as printed (S2: "resolution under the fault not measured" until session J). The v1.7 column judges the old conditions: baseline clean, latency alert fired, ELU max ≥ 0.9 (S2); S1 is as printed. `CPU_ITER=400000` was unchanged.

| run | scen | export ms | gate v1.8 (as printed) | v1.7 conditions | uptime load (1/5/15 min) |
|---|---|---|---|---|---|
| 1 | S2 | 5000 | invalid: resolution under the fault not measured | valid | 3.09 3.13 2.94 |
| 2 | S2 | 5000 | invalid: resolution under the fault not measured | valid | 3.46 2.95 2.80 |
| 3 | S2 | 5000 | invalid: resolution under the fault not measured | valid | 2.80 3.57 3.79 |
| 4 | S2 | 1000 | invalid: resolution under the fault not measured | valid | 1.33 1.64 2.08 |
| 5 | S2 | 1000 | invalid: resolution under the fault not measured | valid | 1.31 2.03 2.19 |
| 6 | S2 | 1000 | invalid: resolution under the fault not measured | valid | 1.37 1.95 2.09 |
| 7 | S1 | 1000 | valid | valid | 2.51 2.27 2.17 |
| 8 | S1 | 1000 | valid | valid | 1.57 1.54 1.67 |

### Onset per signal (s after deploy)
`none` = never crossed. `rate[10s]` at 5000 ms is recorded as-is.

| run | ELU | pool_used | pool_pending | delay p99 | latency p95 rate[1m] | latency p95 rate[10s] | pool wait p95 [1m] | pool wait p95 [10s] | db op p95 [1m] | db op p95 [10s] |
|---|---|---|---|---|---|---|---|---|---|---|
| 1-S2-5000 | +10 | +10 | +10 | +10 | +15 | +15 | +15 | +15 | +15 | +15 |
| 2-S2-5000 | +10 | +10 | +15 | +10 | +15 | +15 | +15 | +15 | +15 | +15 |
| 3-S2-5000 | +10 | +10 | +10 | +10 | +15 | +15 | +15 | +15 | +15 | +15 |
| 4-S2-1000 | +3 | +4 | +6 | +3 | +4 | +4 | +6 | +5 | +4 | +4 |
| 5-S2-1000 | +2 | +2 | +2 | +2 | +3 | +3 | +3 | +3 | +3 | +3 |
| 6-S2-1000 | +2 | +2 | +2 | +2 | +4 | +4 | +4 | +4 | +4 | +4 |
| 7-S1-1000 | +2 | +45 | +91 | +49 | +94 | +94 | +52 | +9 | none | none |
| 8-S1-1000 | +3 | +63 | +103 | +43 | +106 | +10 | +48 | +4 | none | none |

### Leads and sample spacing
Spacing is of the raw ELU samples (their own timestamps), baseline = before the deploy, saturation = ELU onset → drop.

| run | ELU lead over pool_used (intervals / s) | ELU lead over pool_pending (intervals / s) | spacing baseline median / max (s) | spacing saturation median / p95 / max (s) |
|---|---|---|---|---|
| 1-S2-5000 | 0 / 0 | 0 / 0 | 5.001 / 5.008 | 5.116 / 5.336 / 5.346 |
| 2-S2-5000 | 0 / 0 | 1 / 5 | 5.001 / 5.018 | 5.132 / 5.539 / 5.643 |
| 3-S2-5000 | 0 / 0 | 0 / 0 | 5.001 / 5.003 | 5.110 / 5.289 / 5.421 |
| 4-S2-1000 | 1 / 1 | 3 / 3 | 1.001 / 1.004 | 1.110 / 1.260 / 1.391 |
| 5-S2-1000 | 0 / 0 | 0 / 0 | 1.001 / 1.025 | 1.130 / 1.267 / 1.352 |
| 6-S2-1000 | 0 / 0 | 0 / 0 | 1.001 / 1.009 | 1.139 / 1.396 / 1.628 |
| 7-S1-1000 | 43 / 43 | 89 / 89 | 1.001 / 1.004 | 1.001 / 1.002 / 1.005 |
| 8-S1-1000 | 60 / 60 | 100 / 100 | 1.001 / 1.004 | 1.001 / 1.002 / 1.006 |

### Detector replay
Replay = the real `step()` over the two rule templates at 15 s, deploy → end of run. Drop → resolved is measured from `tDrop`.

| run | replay detected_at (s after deploy) | replay resolved_at (s after deploy) | drop → resolved (s) | S2 within 480 s cap |
|---|---|---|---|---|
| 1-S2-5000 | 30 | 315 | 104 | YES |
| 2-S2-5000 | 45 | 330 | 104 | YES |
| 3-S2-5000 | 45 | 330 | 105 | YES |
| 4-S2-1000 | 30 | 225 | 14 | YES |
| 5-S2-1000 | 45 | 345 | 120 | YES |
| 6-S2-1000 | 45 | 345 | 119 | YES |
| 7-S1-1000 | 120 | not resolved | not resolved | n/a (S1 must not resolve: did not) |
| 8-S1-1000 | 135 | not resolved | not resolved | n/a (S1 must not resolve: did not) |

### Cost
Sampled every ~10 s during the run. `samples/s` is the rate of `prometheus_tsdb_head_samples_appended_total` (read from Prometheus `/metrics`). Head series is cumulative across the matrix (the head block is not reset between runs), so only its growth per run is comparable.

| run | samples/s | head series max (cumulative across the matrix) | lgtm CPU mean / max (%) | lgtm mem max (MiB) | demo CPU mean / max (%) | demo RSS max (MiB) |
|---|---|---|---|---|---|---|
| 1-S2-5000 | 146 | 946 | 9.2 / 95 | 1853 | 35.4 / 102 | 189 |
| 2-S2-5000 | 139 | 1926 | 8.3 / 74 | 1782 | 35.9 / 101 | 177 |
| 3-S2-5000 | 134 | 2794 | 8.3 / 43 | 1699 | 35.6 / 100 | 186 |
| 4-S2-1000 | 313 | 3360 | 9.4 / 30 | 1803 | 34.7 / 100 | 163 |
| 5-S2-1000 | 332 | 3698 | 8.7 / 28 | 1883 | 34.3 / 101 | 159 |
| 6-S2-1000 | 330 | 4601 | 10.4 / 39 | 1812 | 34.9 / 101 | 167 |
| 7-S1-1000 | 333 | 5487 | 9.4 / 106 | 1969 | 4.3 / 14 | 171 |
| 8-S1-1000 | 335 | 6372 | 11.6 / 44 | 1861 | 4.7 / 28 | 162 |

## Decision rule (spec §5, applied verbatim)

> Finer resolution is worth building only if **both** hold at a feasible interval:
> 1. In S2, ELU leads `pool_used` by **≥ 2 sample intervals in ≥ 4/5 runs** (the three 1000 ms runs, plus any 2000 ms run).
> 2. That interval keeps the S2 validity gate (v1.7 conditions) with `CPU_ITER=400000` unchanged.
>
> Otherwise: "measured, not distinguishable" and the item is dropped.

**Condition 1: fails.** At 1000 ms the leads over `pool_used` are 1, 0, 0 intervals (runs 4, 5, 6): **0 of 3** reach 2 intervals. At 5000 ms (control) they are 0, 0, 0.

**The optional 2000 ms run was not made.** Spec §5 allows it only if 1000 ms breaks the cost or validity check, and it did not:
- v1.7 validity held in 3/3 S2 runs at 1000 ms (baseline clean, alert fired, ELU max 1.0).
- Cost: lgtm CPU mean 8.7–10.4 % at 1000 ms against 8.3–9.2 % at 5000 ms; lgtm memory max 1803–1883 MiB against 1699–1853 MiB; demo-service CPU mean 34.3–34.9 % against 35.4–35.9 %. Samples appended per second rose 2.3× (about 135–145 → 313–332). Head series is cumulative and compaction-affected, so it is not compared.
- A 2000 ms run could not have changed the result either: 0/3 plus at most one more run is at most 1/5, below the required 4/5.

**Condition 2: holds** (v1.7 conditions valid 3/3 at 1000 ms, `CPU_ITER` unchanged). The rule needs both, so it **fails**.

**Answer: measured, not distinguishable. Finer resolution (v1.9) is not built; the item is dropped.**

Why there is nothing to distinguish (observations, not part of the rule):
- In S2 the fault is on from process start, so ELU, `pool_used` and the event-loop delay all saturate by the first export after the restart: +10 s at 5000 ms, +2 to +4 s at 1000 ms. There is no gradual onset to resolve.
- Saturation does delay the exports: median spacing 1.11–1.14 s instead of 1.00 s at 1000 ms (5.11–5.13 s instead of 5.00 s at 5000 ms), worst gap 1.63 s and 5.64 s. That matches the spec's expectation that the true lead is under a second.
- The S1 rows in the lead table are not meaningful and are not part of the rule. ELU never saturates in S1 (max 0.089–0.097); the "onset" is a 3σ crossing of startup noise at +2/+3 s, and the `pool_used` / `pool_pending` onsets there are the real leak growth.

## Drop → resolve against the 8 min cap

| scenario | runs | drop → resolved (s) | cap 480 s |
|---|---|---|---|
| S2 @5000 | 1, 2, 3 | 104, 104, 105 | within |
| S2 @1000 | 4, 5, 6 | 14, 120, 119 | within |
| S1 @1000 | 7, 8 | not resolved, not resolved | expected: S1 must not resolve (pass) |

**Measured S2 range: 14–120 s, 5 of 6 runs 104–120 s, against the 480 s cap. No S2 run exceeded it, so no `docs/proposals/scenario-drop-cap.md` is written.** The maximum (120 s) is a quarter of the cap.

Caveat on run 4 (14 s): the latency p95 fell below the 1.0 s threshold at 21:05:42, **31 s before the drop** (21:06:13), while the 30 rps load and the fault were still on, and sat at 0.87–0.92 s until the drop (raw series in `4-S2-1000/series.json`, `rule:http-latency-p95`). The four consecutive OK evaluations started before the drop, so it resolved at drop + 14 s. That is not a drop-driven resolution. The other five S2 runs resolve 104–120 s after the drop (the `rate[1m]` window clearing plus four 15 s evaluations).

The runner's own S2 gate printed `resolution under the fault not measured` in all six runs (as v1.8 specifies until session J); the replayed `resolved_at` above is M's substitute, and the replay resolved under the fault in 6/6.

## Notes and limits
- **Replay vs the live detector:** checked on the S1 and S2 fixtures by driving the real `Detector.tick` with the same samples (`onsets.test.ts`, within one 15 s interval). No live detector ran during the matrix, so the live runs rely on that check.
- **Machine load:** `uptime` is recorded per run. Runs 1–3 (5000 ms control) ran at load ≈ 3 with VS Code and a macOS VM open when the matrix started (the spec asks for nothing else on the machine); runs 4–8 at load 1.3–2.5. v1.7 validity held in every run and the control leads (0, 0, 0) are the same as the finer runs, so the conclusion does not depend on this.
- **Not committed:** each run's `app.log` and `recover-app.log` (about 9.5 MB per S1 run, 57 MB for the matrix) stay on disk in the run directories; `*.out` files are git-ignored.
- **Cost method:** this stack does not scrape Prometheus into itself, so `prometheus_tsdb_head_samples_appended_total` was read from Prometheus' own `/metrics` instead of through the query API.
- **Out of scope, untouched:** `METRIC_STEP_S`, templates, `CPU_ITER`, contracts and fixtures.
