# Handoff: session/J-followup (2026-12-03, 14:50 IST)

## Done and verified
- §5.1 `resolve()`: the resolve and the `incident:<id>:followup:<reopen_count>` enqueue run in one transaction (`src/detector/incidents.ts`). `followupJobKey` is in `src/queue/enqueue.ts`.
- §5.2–5.3 handler: `jobTrigger` maps the 4 key shapes, including followup. A stale follow-up writes no row, and its job ends `done` with `last_error='superseded_by_reopen'`. `follows_investigation_id` is set at claim time. `investigate()` is unchanged, and the follow-up gets nothing from the parent.
- §5.4 prompt: `Resolved at <resolved_at>.` and the baseline wording change appear only when resolved. The open-incident prompts are byte-identical to main: the snapshot test was committed on main's code before the change (`test/investigator/prompt-snapshot.test.ts`).
- §5.5 store: `createInvestigation` writes `follows_investigation_id`. New methods: `newestCompletedInEpisode` and `supersedeJob`.
- All spec §5 tests except the runner's are written, and each was red before its change (see the build log).
- `/verify` with Postgres: typecheck passes in all 4 workspaces. Tests: contracts 139/139, demo-service 16/16, app 643/643 (baseline 619), web 67/67, 0 skipped. **VERIFIED**
- `/contract-check`: CONTRACTS UNCHANGED.

## Done, not verified
- No live run: the spec §6 live S2 run needs the new runner (below). Follow-up behaviour is proven only with the scripted provider, fixture tools and a real Postgres.

## Not done (left on purpose: the runner depends on M)
- **§5.6 runner** in `apps/demo-service/scripts/run-scenario.ts`, to do after M merges (M is editing the file):
  - step 4: drop to 6 rps and poll `/api/incidents/summary` every 5 s until resolved. The cap is 8 min, or M's measured max + 1 min if that is lower.
  - step 5: roll back to `FAULT=none, 1.0.0` until resolved, at most 5 min.
  - step 6: wait for the follow-ups, at most 4 min.
  - S2 `resolved_under_fault = resolved_at < rollback time` (S1: `null`), as a pure function with a unit test.
- **§6 acceptance:** one live S2 run with `LLM_PROVIDER=deepseek`, saved to `docs/runs/s2-<UTC>/`. It shows `auto` then `followup` (linked to the auto investigation), both reports stored, and S2 valid.

## Deviations and proposals
- None. No frozen file was needed.
- Known gap, pinned by a test, not fixed: a follow-up can be claimed while the episode's initial investigation is still running. It then runs unlinked (`follows_investigation_id` NULL), with no waiting. In S1/S2 the initial investigation finishes ~37 s after detection, long before the resolve.
  - **The main session should add this to `docs/known-gaps.md`.** That file is not owned by J.
- Pre-existing flaky test, not touched: `handler.test.ts` › "a lease lost mid-handler…" failed once under full-suite load (it hit its 3 s wait cap), then passed on every re-run.

## How to run it
```bash
TRACEOPS_DATABASE_URL=postgres://traceops:traceops@localhost:5432/traceops npm test      # all workspaces, 0 skipped
npm run typecheck
CI=1 npx vitest run -w @traceops/app test/investigator/prompt-snapshot.test.ts           # byte-identical gate
```

## For the integrator
- 5 commits, `3b1c68f..e82451f`. No dependency changes, `package-lock.json` untouched.
- The `.snap` in `apps/traceops/test/investigator/__snapshots__/` is main's prompt text. Never update it with `-u`: a diff there means the initial prompt changed.
- Five older detector tests now also expect the v1.8 `:followup:<n>` job in their job lists.
- K (UI/API) can rely on `trigger='followup'` and `follows_investigation_id` being written. `listInvestigations` is unchanged.
