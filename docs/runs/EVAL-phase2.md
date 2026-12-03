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

## Results
(none yet)
