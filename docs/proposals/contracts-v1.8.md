# Proposal: contracts v1.8, phase 2 (follow-up investigation after resolution)

**From:** main session · 2026-12-03 · **Status:** ACCEPTED by the user 2026-12-03 (phase 2 plan approved). Applied on `contracts/v1.8`.
**Pre-registration:** `docs/runs/EVAL-phase2.md` (`bb96578`). It was committed before this bundle and is never edited.

## Problem
S2 passes 0/6 over rounds 2 and 3 (`docs/runs/EVAL.md`, `EVAL-round3.md`). Apart from validation (V3 bare numbers, not addressed here), attribution fails: judged as "if validated", 4 of 6 S2 reports put the decoy `db_pool_exhaustion` on top. There are two structural causes (`docs/known-gaps.md`, "Evaluation design (S2)").

**(a) Onsets tie, more coarsely than recorded.**
- The model sees `query_metric` at a 15 s step (`METRIC_STEP_S`), with every p95 through `rate(...[1m])`.
- The raw 5 s export also ties.
- ELU is measured on the starved event loop, which also runs the export timer, so the true lead may be under a second.
- This is gated by a no-LLM measurement (session M), not built here.

**(b) The discriminator arrives after the investigation.**
- The pool recovering on the load drop comes ≥ 3 min after detection, and the investigation ends about 35 s after detection.
- Under the v1.7 protocol (`DROP_S = 60`), an S2 incident does not even resolve under the fault. In `docs/runs/s2-20261119T212636Z` it was still `open` at collection and resolved only after the eval driver's `FAULT=none` redeploy.

## Evidence
- `docs/runs/s2-20261119T212636Z/summary.json`: `incident.status = open`, `tDrop` → `tEnd` = 60 s.
- `apps/traceops/src/tools/render.ts`: `METRIC_STEP_S = 15`. `packages/contracts/src/telemetry.ts`: `rate(...[1m])`.
- `apps/demo-service/scripts/run-scenario.ts:33`: `DROP_S = 60`.
- `deriveWindows` (v1.7): a follow-up 8 min after detection would get an 8-min baseline. That reaches before the runner's 7-min healthy baseline, into the previous run's recovery.

## Change (one commit)
| # | Item | Frozen files | Code in the contract commit | Implemented by |
|---|---|---|---|---|
| 1 | Resolve enqueues `incident:<id>:followup:<reopen_count>` in the resolve tx; the follow-up never reads earlier reports; a stale one → `superseded_by_reopen` | detection.md §4, persistence.md §2/§3 | none | J |
| 2 | `trigger` += `followup`; `follows_investigation_id` | persistence.md §1, `seams.ts` | migration `003_v1_8.sql`; both stores read the column; dev seeds set null | J (set at claim), K (memory store, UI) |
| 3 | `deriveWindows(incident, start)`, baseline length anchored to `detected_at` | detection.md §6, `incident.ts` | every caller and test updated | done in the commit |
| 4 | Protocol: drop until resolved (≤ 8 min, provisional), rollback step, S2 gate `resolved_under_fault`, follow-ups graded separately, `pickConclusion` | scenario-db-pool.md, `grading.ts` | runner sets `resolved_under_fault: null` | J (runner), M (measures the cap) |
| 5 | `IncidentSummary.latest_report.report_parsed` | `seams.ts` | both stores set it | K (UI) |
| 6 | `listInvestigations` newest first | `seams.ts` | Pg `ORDER BY started_at DESC, id DESC` | done in the commit |
| 7 | `log_volume` boundary wording (option C) | tools.md §6 | none | docs only |

## Affected sessions
`session/M-measure`, `session/J-followup` and `session/K-ui` all branch from `main` after this merge. Specs: `docs/specs/M-measure.md`, `J-followup.md`, `K-ui.md`.

## Known consequence
Under v1.8 every stored S2 run is scenario-invalid, because none resolved under the fault. Stored runs are not re-graded. The phase 2 eval uses only new runs.
