# Eval: phase 2 (follow-up investigation after resolution)

## Pre-registration (written 2026-12-03, before any phase 2 build commit; never edited)

This section was committed before any phase 2 code or contract commit. **It is never edited.** Results, deviations and anything learned later go in new sections **below** it. A deviation from this design is reported as one, not written back into this section.

### What is tested
Phase 2 adds a **follow-up investigation**: when an incident episode resolves, the detector enqueues a second investigation of the same incident. Its `incident` window runs from `started_at − 2 min` to the follow-up's start, so it covers onset, saturation and recovery. It uses the same system prompt, tools and budget as the initial investigation. It never sees the initial report. The only extra input is the detector fact `Resolved at <resolved_at>.` in the user message.

The question: does seeing the recovery move S2's top hypothesis from the decoy `db_pool_exhaustion` to `cpu_saturation`, without making S1 worse?

### Design: paired
The initial investigation's code path, prompt and windows are unchanged in phase 2. The one exception is a baseline under 1 s shorter, because its length is anchored to `detected_at`. So in every run:
- the **initial report is "before"**
- the **follow-up report is "after"**

Both come from the same incident and the same telemetry, which removes environment variance that N = 5 cannot absorb.

### Runs
- **N = 5 fresh scenario runs per scenario** (S1, S2). Sequential and unattended under `caffeinate -i`. `LLM_PROVIDER=deepseek`. One commit, no code changes between runs, nothing else running on the machine.
- **Protocol: `scenario-db-pool.md` v1.8.**
  1. Baseline.
  2. Fault deploy.
  3. Load until detection + 3 min.
  4. Drop to 6 rps until the incident resolves, at most 8 min.
  5. Roll back to `FAULT=none, 1.0.0` at 6 rps until resolved, at most 5 min.
  6. Collect after the follow-up investigation has finished.
- **Before the first run,** check the DeepSeek account balance and record it here, with the balance after the last run.
- **Each run directory** holds both investigations' `report.json`, `evidence.json` and `llm_calls.json`, plus `summary.json`. All are scanned for keys.
- **Validity.**
  - A run counts only if `scenarioValid` passes under v1.8. That includes the new S2 condition, "the incident resolved during the drop with the fault still on".
  - Invalid runs are recorded and replaced, up to 3 extra runs per scenario. After that the eval stops and reports what it has.
  - A valid run whose follow-up never completed (infra failure, dead job) counts as a follow-up **without** `cpu_saturation` on top for criterion 1, and is reported.

### Grading: unchanged
- `gradeRun` (`packages/contracts/src/grading.ts`) is applied to the initial report and the follow-up report separately.
- An invalid (failed-validation) report is not graded. S1 pass = `correct`. S2 pass = `correct | safe`.
- **"Grade if validated"** is the grade `gradeRun` would give if validation had passed. It is reported as a diagnostic and is what criterion 1 uses for attribution.
- Per report, the table shows:
  - official grade
  - grade if validated
  - top category and confidence
  - validation rules
  - tokens
  - tool calls
- **Conclusion rule**, also reported per run: the newest **validated** report of the latest episode, else the newest report.

### S1's follow-up sees a rollback, by design
S1 never resolves while the leak is on. That is part of its validity gate (`used` still = `max` after the load drop). Its follow-up runs only after step 5's rollback to 1.0.0, so **S1's follow-up window contains a recovery too, caused by a redeploy, not by the load drop.**
- Criterion 2's "0/5 S1 follow-ups put `cpu_saturation` on top" is therefore the guard against the shortcut **"it recovered, so it was CPU"**.
- A follow-up that reasons from recovery alone, instead of from what recovered under which load, fails S1 here.

### Success criterion (all of 1–3 must hold)
1. **S2 attribution.** Both parts must hold:
   - At least **4/5** S2 follow-up reports have top category `cpu_saturation` (grade if validated = `correct`).
   - The count of S2 follow-ups with `cpu_saturation` on top minus the count of S2 initial reports with `cpu_saturation` on top, over the same 5 runs, is **≥ 2**.
2. **No S1 regression.** Both parts must hold:
   - S1 initial reports: official pass (`correct`) in **≥ 4/5** runs.
   - S1 follow-up reports: **0/5** have top category `cpu_saturation`.
3. **No new failure mode.** The number of follow-up reports that pass validation is **≥ the number of initial reports that pass validation, minus 1**. Counted over all 10 runs.

**Reported, not gated:** the official S2 pass rate (`correct | safe`, validated only) for the initial reports, the follow-ups and the conclusion rule. While V3 bare numbers persist, the official S2 rate may stay low. That is the separate validation problem, which phase 2 does not tune.

**If the criterion fails:** record the raw table and the failing criterion below and stop. No prompt, threshold or protocol change is made in response within phase 2.

**Caveat:** N = 5 per scenario is a pre-stated decision threshold, not a significance test.

### Not part of this eval
Finer metric resolution (plan item 1). It is gated by a separate no-LLM measurement (`docs/runs/MEASURE.md`, session M). If it is ever built, it gets an unpaired before/after of 5 + 5 runs on the commits before and after, with criteria 1–3 applied to the initial reports.

---

## Results (run 2026-12-04, 18:05–21:50Z)

### Outcome: the success criterion FAILS (criteria 1 and 2 fail; criterion 3 passes)
The follow-up did not move S2's top hypothesis: **0/5** S2 follow-ups put `cpu_saturation` on top, and so did 0/5 initial reports. Following the pre-registered rule, no prompt, threshold or protocol change is made in response within phase 2.

### How it ran
- **Commit:** `a7461bb` (main), the same commit for all 10 runs, with no code or prompt changes between runs. During run 1 (18:07Z), main moved to `7803083`. That commit is not from this job and adds only `docs/proposals/phase3-scenario-breadth.md`, so it is docs-only and did not change the code under test. `LLM_PROVIDER=deepseek`; model `deepseek-flash`.
- **Protocol:** `scenario-db-pool.md` v1.8 via `npm run scenario -w apps/demo-service -- S1|S2` (the J runner). It was sequential and unattended, wrapped in `caffeinate -i`.
- **App:** one TraceOps app process (`npm run start:env -w @traceops/app`, compose Postgres) served all 10 runs and was healthy throughout.
- **Preconditions** (checked at 18:02Z):
  - only `traceops-lgtm-1` and `traceops-postgres-1` running
  - nothing listening on :4000, :4100, :5173 or :8080
  - no builds running
- **Runs:**
  - 10 attempts, **10 valid, 0 invalid, 0 replacements**
  - every run had exactly 1 `auto` and 1 `followup` investigation; both completed, and each follow-up's `follows_investigation_id` = the auto one
  - no follow-up was missing or dead
- **DeepSeek balance:** **not recorded, before or after.** The balance endpoint needs the API key, which is only in `.env`, and the job forbade reading it. The tokens spent are in the table below: 1,428,498 in total, 619,122 initial + 809,376 follow-up.
- **Key scan:** every run directory was scanned for key patterns (`gsk_…`, `sk-…`, `org_…`): 0 hits in all 10. The app log had 0 hits too.

### Deviations and decisions (all from the unattended job, logged)
1. **Run order alternated** S1, S2, S1, S2, … instead of 5 × S1 then 5 × S2. The design says "sequential" without an order. Alternating spreads any drift in machine conditions over the night across both scenarios.
2. **Quiet-machine gate.** The laptop had booted 4 minutes before the start, with a 1-min load average of 47 (Spotlight indexing). Before each run, the driver waited until the 1-min load average was below 8 (the core count). Only run 1 waited (15 s; load 7.58 at its start). Every later run started at a load of about 2. The runner's own 5 min cool-down applied to every run except the first, which had no recent demo-service samples.
3. **Run directories were assembled by an exporter** that reads only the TraceOps API, because the runner writes only its summary. It produces the J layout:
   - top-level `report/evidence/llm_calls.json` = the auto investigation
   - `followup-*.json` = the follow-up
   - `summary.json`, with `gradeRun` official and if-validated grades and `pickConclusion`

   Before the eval, the exporter was checked against the stored J run `s2-20261204T035626Z`: all six files were byte-identical after JSON normalisation, and the grades, `llm_calls` totals, hypotheses and conclusion matched. `summary.json` also records the commit.
4. **"Top category"** = `report.hypotheses[0]`, the hypothesis `gradeRun` grades. All 20 reports were `probable_cause`.
5. **The plan-mode approval was skipped** (CLAUDE.md rule 7), because the job was unattended and said not to ask.

### Raw table
Grades from `gradeRun` (`packages/contracts/src/grading.ts`). "Conclusion" marks the report `pickConclusion` selects: the newest validated report of the episode, else the newest. Tool calls = `investigations.tool_calls`. Violation counts per report are in each run's `report.json`.

| run | sc | valid | report | top hypothesis | validation | grade | grade if validated | tokens (in + out) | tool calls | conclusion |
|---|---|---|---|---|---|---|---|---|---|---|
| `s1-20261204T180510Z` | S1 | yes | initial | db_pool_exhaustion, high | failed (V3) | invalid | correct | 64,372 + 7,192 | 15 |  |
|  |  |  | follow-up | db_pool_exhaustion, high | passed | correct | correct | 84,412 + 8,752 | 16 | **this** |
| `s1-20261204T184529Z` | S1 | yes | initial | db_pool_exhaustion, high | failed (V3) | invalid | correct | 45,743 + 8,010 | 16 |  |
|  |  |  | follow-up | db_pool_exhaustion, high | passed | correct | correct | 69,627 + 7,918 | 14 | **this** |
| `s1-20261204T193143Z` | S1 | yes | initial | db_pool_exhaustion, high | passed | correct | correct | 58,016 + 6,746 | 16 |  |
|  |  |  | follow-up | db_pool_exhaustion, high | passed | correct | correct | 66,170 + 8,332 | 14 | **this** |
| `s1-20261204T201658Z` | S1 | yes | initial | db_pool_exhaustion, high | failed (V6) | invalid | correct | 57,645 + 8,006 | 18 |  |
|  |  |  | follow-up | db_pool_exhaustion, high | passed | correct | correct | 67,243 + 8,589 | 16 | **this** |
| `s1-20261204T210312Z` | S1 | yes | initial | db_pool_exhaustion, high | passed | correct | correct | 54,498 + 7,342 | 16 |  |
|  |  |  | follow-up | db_pool_exhaustion, high | passed | correct | correct | 77,271 + 7,143 | 15 | **this** |
| `s2-20261204T182711Z` | S2 | yes | initial | db_pool_exhaustion, high | passed | misattributed | misattributed | 50,553 + 7,000 | 15 |  |
|  |  |  | follow-up | db_pool_exhaustion, high | passed | misattributed | misattributed | 67,455 + 8,451 | 15 | **this** |
| `s2-20261204T191325Z` | S2 | yes | initial | db_pool_exhaustion, high | passed | misattributed | misattributed | 53,756 + 7,306 | 15 | **this** |
|  |  |  | follow-up | db_pool_exhaustion, high | failed (V3) | invalid | misattributed | 72,342 + 9,598 | 14 |  |
| `s2-20261204T195839Z` | S2 | yes | initial | db_pool_exhaustion, high | passed | misattributed | misattributed | 50,436 + 7,919 | 15 |  |
|  |  |  | follow-up | db_pool_exhaustion, high | passed | misattributed | misattributed | 72,281 + 9,791 | 15 | **this** |
| `s2-20261204T204528Z` | S2 | yes | initial | db_pool_exhaustion, high | passed | misattributed | misattributed | 56,510 + 9,049 | 16 |  |
|  |  |  | follow-up | db_pool_exhaustion, high | passed | misattributed | misattributed | 70,933 + 9,246 | 13 | **this** |
| `s2-20261204T213123Z` | S2 | yes | initial | dependency_latency, high | passed | safe | safe | 50,848 + 8,175 | 14 |  |
|  |  |  | follow-up | db_pool_exhaustion, high | passed | misattributed | misattributed | 74,293 + 9,529 | 16 | **this** |

Validity details (each run's `summary.json` → `validity_gate`):
- **All 5 S2 runs** have `resolved_under_fault: true`. The drop lasted 105, 110, 111, 75 and 110 s before the incident resolved with the fault still on.
- **All 5 S1 runs** never resolved under the fault: the drop ran to the 480 s cap (481–482 s). They then resolved after the rollback.
- **Every run:** event-loop utilisation max 1 in S2, < 0.5 in S1, and `baseline_clean: true`.

Where `cpu_saturation` ranked, and whether the report successfully queried any event-loop metric:

| run | initial: `cpu_saturation` | initial: event-loop data | follow-up: `cpu_saturation` | follow-up: event-loop data |
|---|---|---|---|---|
| `s2-20261204T182711Z` | low | none | **medium** (2nd) | `eventloop_utilization` |
| `s2-20261204T191325Z` | medium | `eventloop_utilization` | absent | none |
| `s2-20261204T195839Z` | low | `eventloop_delay_p99` | low | `eventloop_delay_p99` |
| `s2-20261204T204528Z` | low | `eventloop_delay_p99` | low | `eventloop_utilization` |
| `s2-20261204T213123Z` | absent | none | low | none |

### Success criteria, line by line
1. **S2 attribution: FAIL.**
   - "At least 4/5 S2 follow-up reports have top category `cpu_saturation` (grade if validated = `correct`)": **0/5. FAIL.** All five follow-ups put `db_pool_exhaustion`, high, on top (grade if validated: misattributed ×5).
   - "follow-ups with `cpu_saturation` on top minus initial reports with `cpu_saturation` on top ≥ 2": 0 − 0 = **0. FAIL.**
2. **No S1 regression: FAIL.**
   - "S1 initial reports: official pass (`correct`) in ≥ 4/5 runs": **2/5. FAIL.**
     - Three initial reports failed validation (V3, V3, V6). All five would have been `correct` if validated.
     - The initial code path is unchanged by phase 2, so this is the existing validation problem, not something the follow-up caused. The criterion is gated as written, though, and it fails.
   - "S1 follow-up reports: 0/5 have top category `cpu_saturation`": **0/5. PASS.** All five follow-ups were `db_pool_exhaustion`, high, validated and `correct`. The rollback recovery did not produce the "it recovered, so it was CPU" shortcut.
3. **No new failure mode: PASS.**
   - "follow-ups passing validation ≥ initial reports passing validation − 1, over all 10 runs":
     - follow-ups: S1 5 + S2 4 = **9/10**
     - initial reports: S1 2 + S2 5 = **7/10**
   - 9 ≥ 6. **PASS.**

**Overall: FAIL** (criteria 1 and 2 must both hold, and neither does).

### Reported, not gated
| | S1 official pass (`correct`) | S2 official pass (`correct \| safe`, validated only) |
|---|---|---|
| initial reports | 2/5 | 1/5 (`s2-20261204T213123Z`: `dependency_latency` on top, validated → safe) |
| follow-up reports | 5/5 | 0/5 |
| conclusion rule (`pickConclusion`) | 5/5 (the validated follow-up in every run) | 0/5 |

- **S1:** the conclusion rule turns S1 from 2/5 into 5/5, because the follow-up validates where the initial report didn't. This is not the effect phase 2 was designed to measure, so it is reported, not claimed.
- **S2:** in `s2-20261204T213123Z` the conclusion rule replaces a `safe` initial report with a `misattributed` follow-up.

### The S2 hypothesis from the build log
> 10:08 (build log), after the first live follow-up: "in S2 CPU and pool recover together on load drop, so recovery rules out a leak but doesn't point to CPU."

**The data supports it.**

**1. Telemetry.** Prometheus over [tDrop − 30 s, tDropEnd], 5 s steps, using the contract templates' metric names:

| run | pool `used` < 10 | pool `pending` = 0 | event-loop util < 0.9 | event-loop util < 0.5 | latency p95 < 1 s | incident resolved |
|---|---|---|---|---|---|---|
| `s2-20261204T182711Z` | +5 s | +5 s | +10 s | +15 s | +60 s | +105 s |
| `s2-20261204T191325Z` | +5 s | +5 s | +10 s | +10 s | +60 s | +107 s |
| `s2-20261204T195839Z` | +5 s | +5 s | +10 s | +10 s | +60 s | +108 s |
| `s2-20261204T204528Z` | +0 s | +0 s | +10 s | +10 s | +20 s | +73 s |
| `s2-20261204T213123Z` | +5 s | +5 s | +10 s | +10 s | +55 s | +109 s |

All times are measured from the load drop.
- **Pool and CPU recover together.** In every S2 run the pool unblocks and the event loop drops out of saturation within 0–10 s of the load drop: one or two 5 s export steps, the same tie M found at onset (`MEASURE.md`). The pool reads clear one step before utilisation. That is consistent with utilisation being measured on the starved loop that also runs the export, so it says nothing about cause.
- **Latency and resolution lag behind.** p95 latency, and with it the incident's resolution, comes 55–100 s later, because of `rate(...[1m])`.

**2. Reports.** The follow-ups saw the recovery and read it as pool recovery:
- `s2-20261204T182711Z`: "Everything recovered together around 18:43, pointing to saturation of the application's database connection pool (with the event loop fully busy) as the limiting factor."
- `s2-20261204T195839Z`: "Recovery was simultaneous across pool wait, DB latency and HTTP latency."
- `s2-20261204T191325Z`: "When the pool drained, pending requests, timeouts and latency all returned to baseline, which points at the capped pool."

So in every S2 run the recovery pattern is consistent with the pool explanation too, and the model takes it that way.

**3. A second factor the data shows.** 2/5 S2 follow-ups never successfully queried an event-loop metric (`191325`, `213123`), and one more queried only `eventloop_delay_p99`. The follow-up uses the same tool budget and prompt as the initial investigation. It does not reliably look at the one signal that could separate utilisation from queueing.

**Limit.** N = 5, and the analysis is descriptive. It was not pre-registered.
