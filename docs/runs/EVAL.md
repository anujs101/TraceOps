# Eval: round 2 (harness + enforcement), 2026-11-19

Code: main `fa37124` (contracts v1.5, round-2 merge). Provider `deepseek` (model `deepseek-flash`). Sequential and unattended under `caffeinate -i`, 17:40–19:27Z. No code changes between runs. The driver, collector, table script and log are in [`eval-20261119T174051Z/`](eval-20261119T174051Z/). Each run dir holds summary, report, evidence and llm_calls, all scanned for keys.

## Raw table
| run | scenario | valid | baseline covered | top hypothesis | confidence | validation | grade | grade if validation had passed | tokens | query_metric |
|---|---|---|---|---|---|---|---|---|---|---|
| `s1-20261119T174053Z` | S1 | yes | yes | db_pool_exhaustion | high | passed | correct | correct | 57,508 | 8 ok / 1 refused |
| `s1-20261119T175525Z` | S1 | yes | yes | db_pool_exhaustion | high | passed | correct | correct | 53,041 | 8 ok / 1 refused |
| `s1-20261119T181515Z` | S1 | yes | yes | db_pool_exhaustion | high | failed (22×V3) | invalid | correct | 55,597 | 8 ok / 1 refused |
| `s2-20261119T183517Z` | S2 | yes | yes | db_pool_exhaustion | high | failed (19×V3) | invalid | misattributed | 54,308 | 8 ok / 1 refused |
| `s2-20261119T185248Z` | S2 | yes | yes | db_pool_exhaustion | high | failed (24×V3, 1×V5) | invalid | misattributed | 50,281 | 8 ok / 3 refused |
| `s2-20261119T191005Z` | S2 | yes | yes | cpu_saturation | high | failed (17×V3) | invalid | correct | 51,979 | 8 ok / 3 refused |

- **S1:** 2/3 valid runs graded correct (3 runs, 0 invalid)
- **S2:** 0/3 valid runs graded correct (3 runs, 0 invalid)

Grades come from `gradeRun` (`packages/contracts/src/grading.ts`). An invalid run is not graded. "Grade if validation had passed" is shown only for diagnosis; it does not count.

## Pass rate per scenario
- **S1: 2/3** (all 3 runs valid). Run 3 had the right hypothesis but failed validation after the repair round (21 bare numbers + 1 unused key).
- **S2: 0/3** (all 3 runs valid). All three failed validation on bare numbers. Even if they had validated, 2 would be misattributed (decoy `db_pool_exhaustion` on top) and 1 correct (`s2-20261119T191005Z`, `cpu_saturation` high).

## Run facts (all 6)
- `scenarioValid` passed, the derived baseline window was covered by healthy 1.0.0 traffic, and the incident resolved normally (30–105 s, no DB edits).
- 0 LLM errors, 7 LLM calls per run (6 in S2 run 2), detection to report 30–35 s, 0 log-hygiene hits.
- Tokens per run were 50–58k, 322,714 in total.
- Machine load (1 min) was 2–4, except S1 run 3 (~7–9).

## Observations (recorded, not acted on)
- **Bare numbers are the only validation blocker.** Runs 3–6 failed validation with 17–24 unbound quantities each, mostly in timeline events and observations. S2 run 2 also had 1×V5. The new repair hints were sent each time (one repair round per run), but the reports still failed.
- **The metric cap holds, but refused calls use up the log reserve.**
  - Every run stopped at 8 ok query_metric calls, and the model kept asking for more (1–3 refused per run).
  - Refused calls count toward the 12, as v1.5 specifies, so the calls left for log tools shrank.
  - In `s2-20261119T191005Z`, 8 ok + 3 refused metric calls plus 1 log_volume took all 12 calls, so all 3 log calls were refused.
  - Every run had at least one log call refused by the global budget.
- **S2 onsets.** In runs 1 and 2, pool, pending, event-loop delay and utilisation all started at the same 5 s step. The run graded correct-if-validated (`…191005Z`) is the only one where `eventloop_utilization` started one step (5 s) earlier than everything else, and the model queried it.
- **Validator false positive.** In S1 run 3, the text "(version 1.0.1)." yields the token `1.0.1)`, which is counted as an unbound quantity (`packages/contracts/src/quantities.ts`: `)` is stripped before the trailing `.`). Without it the report would still have failed on 21 other bare numbers.

## Re-validated under v1.7 (2026-11-22)
On main `d3e71d5` (contracts v1.7, `b3436b2`), every stored `docs/runs/*/report.json` (17 runs) was re-run through `validateReport` with its stored `evidence.json`, and graded with `gradeRun`. This was read-only: no LLM, and no stored report, evidence or summary was edited. The two S2 dirs without a report (`s2-20261119T132445Z`, `…134241Z`, invalid scenario runs) are skipped. All 17 runs are scenario-valid. Apart from the v1.7 changes, the current validator reproduces every stored verdict and violation exactly.

**Two runs stored as `passed` now fail, both because of item 9 (V3 timeline placeholders):**
- **`s1-20261119T104115Z` flips from passed to failed.** This is the run shown as "Validated" in the submitted video. Its timeline cites `{pool_used_early}` and `{pool_used_mid}`, and no observation binds either key. Under v1.7 it is **not validated**. Its top hypothesis (`db_pool_exhaustion`, high) would still be correct if it validated.
- **`s1-20261119T174053Z`** (round 2, S1 run 1) flips from passed to failed: its timeline cites `{lat_jump}` and `{err_jump}`, which are unbound.

No run flips from failed to passed. Item 4 removes the `1.0.1)` false positive from two runs, but both still fail on other bare numbers.

| run | round | scenario | stored verdict (rules) | v1.7 verdict (rules) | change | grade stored → v1.7 | grade if validated |
|---|---|---|---|---|---|---|---|
| `s1-20261119T102626Z` | first live | S1 | failed (1×V0) | failed (1×V0) | — | invalid → invalid | safe |
| `s1-20261119T104115Z` | first live | S1 | **passed** | **failed (2×V3)** | **+2 V3: timeline.1/2 unbound `{pool_used_early}`, `{pool_used_mid}`** | **correct → invalid** | correct |
| `s1-20261119T142737Z` | 1 | S1 | failed (1×V3) | failed (1×V3) | — | invalid → invalid | correct |
| `s2-20261119T111534Z` | first live | S2 | failed (7×V1, 6×V3) | failed (7×V1, 23×V3) | +17 V3: timeline `{tl_*}` unbound | invalid → invalid | misattributed |
| `s2-20261119T144936Z` | 1 | S2 | failed (26×V3) | failed (26×V3) | — | invalid → invalid | misattributed |
| `s1-20261119T174053Z` | 2 | S1 | **passed** | **failed (2×V3)** | **+2 V3: timeline.3 unbound `{lat_jump}`, `{err_jump}`** | **correct → invalid** | correct |
| `s1-20261119T175525Z` | 2 | S1 | passed | passed | — | correct → correct | correct |
| `s1-20261119T181515Z` | 2 | S1 | failed (22×V3) | failed (21×V3) | −1 V3: `1.0.1)` (item 4) | invalid → invalid | correct |
| `s2-20261119T183517Z` | 2 | S2 | failed (19×V3) | failed (18×V3) | −1 V3: `1.0.1)` (item 4) | invalid → invalid | misattributed |
| `s2-20261119T185248Z` | 2 | S2 | failed (24×V3, 1×V5) | failed (24×V3, 1×V5) | token `1)` now reported as `1` (still flagged) | invalid → invalid | misattributed |
| `s2-20261119T191005Z` | 2 | S2 | failed (17×V3) | failed (17×V3) | — | invalid → invalid | correct |
| `s1-20261119T195710Z` | 3 | S1 | passed | passed | — | correct → correct | correct |
| `s1-20261119T201212Z` | 3 | S1 | passed | passed | — | correct → correct | correct |
| `s1-20261119T203158Z` | 3 | S1 | passed | passed | — | correct → correct | correct |
| `s2-20261119T205146Z` | 3 | S2 | failed (1×V0) | failed (1×V0) | message now `summary is 605 chars; must be <= 600 (cut at least 5)` (item 5) | invalid → invalid | correct |
| `s2-20261119T210903Z` | 3 | S2 | failed (5×V3) | failed (5×V3) | — | invalid → invalid | misattributed |
| `s2-20261119T212636Z` | 3 | S2 | failed (1×V1, 15×V3) | failed (1×V1, 15×V3) | — | invalid → invalid | misattributed |

**Pass rates (validated and graded correct, out of valid runs):**
| round | S1 stored → v1.7 | S2 stored → v1.7 |
|---|---|---|
| round 2 (`fa37124`) | 2/3 → **1/3** | 0/3 → 0/3 |
| round 3 (`30046b2`) | 3/3 → **3/3** | 0/3 → 0/3 |
| first live + round 1 (not part of a counted round) | 1/3 → 0/3 | 0/2 → 0/2 |

- The round-3 result (S1 3/3) and the recommendation to record on `30046b2` still stand: none of the round-3 timelines use unbound placeholders.
- The video's on-screen example (`s1-20261119T104115Z`) would not be shown as Validated under v1.7.
- Script (scratch, not committed): it loads `apps/traceops/src/report/validator.ts` and `gradeRun` and loops over `docs/runs/s[12]-*/`. It changes nothing on disk.
