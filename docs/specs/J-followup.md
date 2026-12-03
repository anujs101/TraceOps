# Spec J: follow-up investigation after resolution (phase 2)

**Branch:** `session/J-followup` · **Model:** Opus · **Owns:** `apps/traceops/src/{detector,queue,db,app}/`, `apps/traceops/test/{detector,queue,db,app}/`, `apps/traceops/src/investigator/prompt.ts` (one line, §5.4), `apps/traceops/test/investigator/`, `apps/demo-service/scripts/run-scenario.ts` (+ dependency additions in `apps/traceops/package.json`)
**Starts from:** `main` after the contracts v1.8 merge **and after session M has finished**. M's measured drop → resolve time feeds §5.6. Read `docs/contracts/README.md` (v1.8), `docs/proposals/contracts-v1.8.md` and `docs/runs/MEASURE.md`. `docs/runs/EVAL-phase2.md` is read-only.

## 1. Goal
Every resolved incident episode gets a follow-up investigation, linked to the episode's initial one. The scenario runner gives S2 time to resolve under the fault, then rolls back, so the eval can compare the initial report ("before") with the follow-up ("after") on the same incident.

## 2. Owns
The paths above. `src/tools/`, `src/report/`, `src/llm/`, `src/api/`, `apps/web/`, the contracts and `seams.ts` are read-only.

## 3. Contracts
- `detection.md` §4: resolve + enqueue `incident:<id>:followup:<reopen_count>` in one transaction; a stale follow-up ends `superseded_by_reopen`.
- `detection.md` §6: `deriveWindows(incident, start)`. This is already done in the contract commit; do not change it.
- `persistence.md` §1–§3: `trigger = 'followup'`, and `follows_investigation_id` set at claim time to the newest **completed** investigation of the same episode (`started_at ≥ incidents.started_at`), else NULL.
- `scenario-db-pool.md` v1.8:
  - load timeline steps 4–6
  - the S2 gate `resolved_under_fault`
  - the "Follow-up investigations" section
- `seams.ts`: `InvestigationRow.trigger`, `follows_investigation_id`.

## 4. Inputs
- `@traceops/contracts`: `deriveWindows`, `scenarioValid`, `SignalSummary.resolved_under_fault`, `pickConclusion`.
- Migration `003_v1_8.sql` (already in place) and a real local Postgres (`TRACEOPS_DATABASE_URL`, environment.md §4).
- `docs/runs/MEASURE.md`: the measured drop → resolve times.

## 5. Build
1. **Resolve enqueues** (`src/detector/incidents.ts`): `resolve()` becomes one transaction that sets resolved and enqueues the follow-up key with the incident's current `reopen_count`. Add a `followupJobKey` next to `autoJobKey` in `src/queue/enqueue.ts`.
2. **Trigger** (`src/app/handler.ts`): `jobTrigger` maps `:followup:<n>` → `followup`. `createInvestigation` accepts `followup` and `followsInvestigationId`.
3. **Claim-time handling** (handler):
   - For a follow-up job, read the incident. If `reopen_count ≠ <n>`, write no investigation and finish the job `done` with `last_error = 'superseded_by_reopen'`.
   - Otherwise set `follows_investigation_id` to the newest completed investigation of the episode (or NULL) and run the ordinary `Investigate`, unchanged.
   - The follow-up gets **no** earlier report text, hypotheses or evidence ids.
4. **The one prompt line** (`src/investigator/prompt.ts`): `buildUserMessage` adds `Resolved at <resolved_at>.` right after the "Started at …, detected at …." line, **only** when `incident.resolved_at` is non-null. One more edit is allowed, a factual one found by the v1.8 contract review. The windows line says the baseline is "(same length, immediately before)", which v1.8 makes false for a follow-up, whose baseline is anchored to detection. Fix it **only when `resolved_at` is non-null**, e.g. "(immediately before; anchored to detection, so shorter than the incident window)". The text for an open incident must stay byte-identical. No other prompt change, no new rules, no wording edits.
5. **Store** (`src/db/store.ts`):
   - `createInvestigation` writes `follows_investigation_id`.
   - Add a query for "newest completed investigation of the episode".
   - `listInvestigations` newest-first and `report_parsed` already landed in the contract commit. Keep them.
6. **Runner** (`apps/demo-service/scripts/run-scenario.ts`). Replace M's fixed `DROP_S` with the v1.8 timeline:
   - **Step 4:** drop to 6 rps and poll `GET /api/incidents/summary` on `:4000` every 5 s until the run's incident is `resolved`, or the cap passes. The cap is 8 min, or M's measured maximum + 1 min if that is lower and M reports it.
   - **Step 5:** roll back to `FAULT=none, 1.0.0` at 6 rps until resolved, at most 5 min.
   - **Step 6:** wait until every follow-up of the incident has finished, at most 4 min.
   - **`resolved_under_fault`** (S2) = the incident's `resolved_at` < the rollback time. S1 sets `null`.
   - Keep writing `runs/<S>-<UTC>-summary.json` only.

**Tests, each named and failing before its change:**
- a resolve writes exactly one follow-up job, and a retried resolve transaction still writes one
- a reopen before the claim → superseded, no investigation row, job `done` with the reason
- `follows_investigation_id` = the newest completed investigation of the episode, and NULL when there is none (e.g. the initial one failed)
- an investigation from the previous episode is never chosen as the parent
- **the initial prompt is byte-identical:** `buildUserMessage`/`buildSystemPrompt` for an open incident equal a snapshot taken on `main` before the change
- the follow-up user message contains `Resolved at <resolved_at>.` exactly once
- `jobTrigger` covers all four key shapes
- the runner's S2 `resolved_under_fault` is computed from `resolved_at` vs the rollback time (pure function, unit-tested)

## 6. Acceptance (show the output)
- **`/verify` green** in all 4 workspaces with Postgres up: 0 skipped, no test count below main's. Show one red→green.
- **One live S2 run** (`scenario-runner` skill, `LLM_PROVIDER=deepseek`, a single run, **not** the eval). It must show:
  - the incident resolved under the fault
  - two investigations: `auto`, then `followup` with `follows_investigation_id` = the auto one
  - both reports stored
  - `scenarioValid` S2 = valid

  Save it to `docs/runs/s2-<UTC>/`. This is the only LLM spend in J.
- **`/contract-check`** → `CONTRACTS UNCHANGED`.

## 7. Out of scope
- Prompt wording beyond the one line, validator rules, tool budgets, detection thresholds, `reopen_window_s`.
- Showing the earlier report to the follow-up.
- Metric resolution (M / v1.9).
- The UI and API routes (K).
- The phase 2 eval itself. The main session runs it after K, following `docs/runs/EVAL-phase2.md`.
- Tier 2.

## 8. Stop conditions
- Anything needs a frozen file (including `seams.ts` or `InvestigateInput`) → write `docs/proposals/<topic>.md` and stop.
- The live S2 run does not resolve under the fault within the cap → stop and report. No `CPU_ITER` or load change.
- The same approach fails twice → stop and ask.
