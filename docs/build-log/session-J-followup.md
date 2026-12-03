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
