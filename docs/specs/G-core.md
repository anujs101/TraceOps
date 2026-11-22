# Spec G: detector, queue, database, app wiring (close-out)

**Branch:** `session/G-core` · **Model:** Opus · **Owns:** `apps/traceops/src/{detector,queue,db,app}/`, `apps/traceops/test/{detector,queue,db,app}/`, `apps/demo-service/scripts/run-scenario.ts` (+ dependency additions in `apps/traceops/package.json`)
**Starts from:** `main` after the contracts v1.7 merge. Read `docs/contracts/README.md` (v1.7 amendments) and `docs/proposals/contracts-v1.7.md` first.

## 1. Goal
Close the detector, queue and persistence gaps:
- a reopened incident is investigated again, as a new episode with its own windows
- severity is right after a restart
- a handler whose lease was lost stops
- the per-attempt report results and the incident summary are stored and read in one query
- the scenario runner stops overwriting committed evidence

## 2. Owns
The paths above. Everything else is read-only, including `src/report/`, `src/api/`, `src/tools/` and `src/investigator/`.

## 3. Contracts
- `detection.md` §4: reopen enqueues `incident:<id>:reopen:<reopen_count>` in the same transaction; reopen moves `started_at`/`detected_at` to the new episode, clears `resolved_at`, and leaves `first_started_at` alone.
- `detection.md` §5: severity is `critical` iff every rule in the group fired (the merged trigger covers every rule).
- `detection.md` §6: `deriveWindows` uses `started_at`, which is now the current episode's start.
- `persistence.md` §1/§1a: `incidents.first_started_at` and `reports.attempts` (migration `002_v1_7.sql` is already applied by the v1.7 commit); §2 idempotency keys and leases.
- `seams.ts`: `InvestigationStore.listIncidentSummaries`, `IncidentSummary`.

## 4. Inputs
- `@traceops/contracts`: `Incident` (with `first_started_at`), `deriveWindows`, `ReportApi`.
- `src/seams.ts`: `InvestigationStore`, `IncidentSummary`, `InvestigateInput.isCancelled`. `src/report/generate.ts`: `ReportRow` (gains `attempts`).
- A real local Postgres: `TRACEOPS_DATABASE_URL=postgres://traceops:traceops@localhost:5432/traceops` (environment.md §4; `docker compose -f infra/compose.yml up -d postgres`).

## 5. Build
1. **Reopen** (`src/detector/incidents.ts`): one transaction does `reopen_count++`, the new episode times, `status='open'`, `resolved_at=null`, and an enqueue with the reopen key. Change the "reopens the SAME incident" test on purpose: it must now see 2 job rows and the new `started_at`, with `first_started_at` unchanged.
2. **Restart severity** (no contract change): compute severity from the merged trigger (critical iff it covers every rule id in the group), not from the in-process episode. A test restarts the detector mid-incident and reproduces the merged-trigger case from `docs/known-gaps.md`.
3. **Lost lease** (no contract change):
   - `JobHandler` becomes `(job, signal: AbortSignal)`.
   - The worker aborts the signal when `heartbeat` returns false.
   - `src/app/handler.ts` folds `signal.aborted` into the `isCancelled` it passes to `Investigate`, and writes nothing after the abort is seen.
   - Test: a lease is lost mid-handler, the handler stops at the next cancel check, and the reclaimed run is the only writer.
4. **`reports.attempts`**: `PgInvestigationStore.reportSink.save` writes it, and `getReport` returns it.
5. **`listIncidentSummaries`**: replace the v1.7 stub with one SQL query (`LATERAL` latest investigation + its report, plus a count). `top_hypothesis` = `ReportApi.safeParse(report)`'s first hypothesis or null.
6. **Runner** (`apps/demo-service/scripts/run-scenario.ts`): write `runs/<S>-<UTC>-summary.json` and never touch the committed `S1-summary.json`/`S2-summary.json`.

## 6. Acceptance (show the output)
- `/verify` green in all 4 workspaces with Postgres up: **0 skipped**, and no test count below main's.
- Tests named for each item in §5, each failing before the change. Show one red→green, by mutation or a pre-change run.
- `git status` after a scenario dry run shows no change to `apps/demo-service/runs/S1-summary.json`.
- `/contract-check` → `CONTRACTS UNCHANGED`.

## 7. Out of scope
- tools, validator, report generation, prompts (H)
- HTTP routes and UI (I)
- live scenario runs and any LLM spend
- detection rule thresholds
- a `reopen_window_s` change
- Tier 2

## 8. Stop conditions
- Anything needs a frozen file → write `docs/proposals/<topic>.md` and stop.
- The lost-lease abort can't be done without changing `InvestigateInput` → stop: that's a seam change.
- The same approach fails twice → stop and ask.
