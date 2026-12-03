# Build log: session J (follow-up investigation)

Branch `session/J-followup`, from main `6f03c14`. Spec `docs/specs/J-followup.md`.

## Scope for this session
Built now: spec §5.1–5.5 (resolve enqueues the follow-up, the handler's trigger and claim-time handling, the store, the prompt line).

**Excluded** by the user's instruction: spec §5.6, the runner `apps/demo-service/scripts/run-scenario.ts`. Session M is editing that file, and its drop cap comes from M's measurement. This covers drop-until-resolved, rollback, waiting for follow-ups, S2 `resolved_under_fault` and its test. The §6 live S2 run is deferred with it.

The user added one edge case: a follow-up can be claimed while the episode's initial investigation is still running. It then runs unlinked (`follows_investigation_id` NULL), with no waiting logic. A test pins this behaviour.

## Baseline (14:45 IST)
Postgres is up. `npm test -w @traceops/app` with `TRACEOPS_DATABASE_URL` set: 619 passed, 0 skipped.

## Step 1: snapshot of the initial prompt (14:45)
Added `test/investigator/prompt-snapshot.test.ts` with 4 snapshots: `buildSystemPrompt`, `buildUserMessage`, `buildReportSystemPrompt` and `buildReportUserMessage`, all for the open S1 incident. They were written against main's unchanged `prompt.ts`, and the `.snap` is committed. Re-run with `CI=1`: 5/5 pass.

## Step 2: resolve enqueues the follow-up (14:46)
- Added `followupJobKey` in `src/queue/enqueue.ts`.
- `IncidentManager.resolve` now runs in `withTransaction`: UPDATE … RETURNING id, reopen_count, then enqueue `:followup:<reopen_count>`. `detector.ts` is unchanged.
- **Red→green:** 4 new tests in `test/detector/detector.test.ts` (resolve + follow-up enqueue block). They failed before the change (`4 failed | 26 passed`) and pass after it:
  - one job per resolve
  - a failed transaction rolls back both writes, and the retry writes one job
  - the key is idempotent
  - the reopen → `:followup:1` path
- 5 older tests assert the exact job list, so they now also expect the v1.8 `:followup:<n>` job. Only those expectations changed, nothing else in the tests.
- Detector + queue: 103/103 pass.
- Unrelated flake: one full-suite run (14:47) failed `handler.test.ts` › "a lease lost mid-handler…". It hit its 3000 ms wait cap for the heartbeat abort under parallel load. Re-runs: 3/3 green in isolation, and 2/2 full-suite runs at 628/628. The flake was already there, and step 2 touches nothing on that path.

## Step 3: store (14:47)
- `createInvestigation` takes `trigger: InvestigationRow['trigger']` and `followsInvestigationId`.
- New `newestCompletedInEpisode(incidentId, episodeStartedAt)`: completed, `started_at ≥` the episode start, ordered `started_at DESC, id DESC`.
- New `supersedeJob(jobId)`: sets `last_error = 'superseded_by_reopen'`. `completeJob` leaves `last_error` as is.
- **Red→green:** 5 new DB tests failed before the change (`5 failed | 24 passed`, and the typecheck hook was red), then 29/29 passed after it. They cover:
  - newest completed wins over newer failed, cancelled or running ones
  - NULL when the initial investigation failed or is still running
  - a previous-episode investigation (including one 1 ms before the episode start) or one from another incident is never chosen, and `started_at` equal to the episode start counts
  - `supersedeJob` + done keeps the reason

## Step 4: handler (14:48)
- `jobTrigger` maps keys as follows: `:auto` and `:reopen:<n>` → auto, `:followup:<n>` → followup, anything else → manual. New `followupEpisode(key)`. `HandlerStore` now includes the new store methods.
- At claim, for a follow-up job:
  - If `incident.reopen_count ≠ <n>`, the handler calls `supersedeJob` and returns. No investigation row and no LLM call. The worker completes the job as `done`.
  - Otherwise `follows_investigation_id = newestCompletedInEpisode(incident.id, incident.started_at)`.
  - `investigate()` is called exactly as before.
- **Red→green:** 7 tests failed before the change (`7 failed | 9 passed`) and 16/16 passed after it:
  - jobTrigger covers all 4 key shapes
  - a superseded follow-up writes no row, ends done with the reason, and makes no provider call
  - a follow-up links to the completed parent, and its report is stored
  - provider input never contains the parent's report marker or the parent's id
  - NULL when the initial investigation failed
  - **pinned known gap:** if the initial investigation is still running, the follow-up runs unlinked (NULL), with no waiting
  - a previous-episode investigation is never chosen as the parent
- Full app suite: 639 passed. Typecheck clean.

## Step 5: the prompt line (14:49)
- `buildUserMessage` adds `Resolved at <resolved_at>.` right after "Started at …, detected at …", only when `resolved_at` is non-null.
- `windowsSection(w, resolved)`: when resolved, the baseline note reads "(immediately before; anchored to detection, so shorter than the incident window)". The open text is unchanged. No other prompt change.
- **Red→green:** 3 new tests failed before the change (`3 failed | 72 passed`) and passed after it, 75/75 investigator tests with `CI=1`:
  - the line appears exactly once, right after the Started line
  - the report message inherits it once
  - the baseline wording changes only when resolved
- The step-1 snapshots, taken on main, still pass unchanged: the `.snap` file is untouched (`git status` shows no snapshot diff).
- Full app suite: 643 passed. Typecheck exit 0.

## Step 6: close-out (14:50)
- `/verify`: typecheck clean in all 4 workspaces. Tests: contracts 139/139, demo-service 16/16, app 643/643, web 67/67, 0 skipped. VERIFIED.
- `/contract-check`: CONTRACTS UNCHANGED.
- Handoff written to `docs/handoff/session-J-followup.md`. It lists the runner §5.6, the live S2 run, and the known-gaps entry, which the main session has to add.
