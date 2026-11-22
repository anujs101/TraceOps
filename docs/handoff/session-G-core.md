# Handoff: session/G-core

## Done and verified
- `/verify` (this turn, Postgres up, `TRACEOPS_DATABASE_URL` inline): typecheck passes in all 4 workspaces; tests contracts 131/131, demo-service 16/16, app 603/603 (main: 594), web 48/48; 0 skipped. `VERIFIED`. `/contract-check`: `CONTRACTS UNCHANGED`.
- §5.1 Reopen = new episode: one transaction does `reopen_count++`, new `started_at`/`detected_at`, `first_started_at` kept, enqueue `incident:<id>:reopen:<n>` (`302154e`).
- §5.2 Restart severity: `critical` iff the stored or merged trigger covers every rule id of the group (`8ec51c4`).
- §5.3 Lost lease: `JobHandler(job, signal)`. The worker aborts on a failed heartbeat. The handler treats the abort as a cancel and drops all later writes (`de4c5af`).
- §5.4 `reports.attempts`: written on insert and upsert, returned by `getReport` (`b33f9de`).
- §5.5 `listIncidentSummaries`: one SQL statement. A test asserts 1 `pool.query` call (`2b707dc`).
- §5.6 Runner writes `runs/<S>-<UTC>-summary.json`. `S1 --dry-run` followed by `git status` showed no change under `runs/` (`b134e31`).
- Every §5 item has a test that was red before its change. The red output is in `docs/build-log/session-G-core.md`.

## Done, not verified
- Runner live path: no live scenario was run, because that's out of scope and spends tokens. Only the dry run and typecheck were checked.
- The lost-lease abort is only seen at the next heartbeat (30 s), and a write already in flight still completes. This is documented in the build log, not closed.

## Not done
- Nothing from §5.

## Deviations and proposals
- None. No frozen file was touched and no proposal was written.
- `jobTrigger` now maps `:reopen:<n>` to `auto`. Before, a reopen investigation would have been recorded as `manual`.

## How to run it
```bash
docker compose -f infra/compose.yml up -d postgres
TRACEOPS_DATABASE_URL=postgres://traceops:traceops@localhost:5432/traceops npm test
npm run typecheck
cd apps/demo-service && npx tsx scripts/run-scenario.ts S1 --dry-run   # writes runs/S1-<UTC>-summary.json (gitignored)
```

## For the integrator
- **`ReportAttempt` is a local copy.** `src/db/store.ts` exports `ReportAttempt = { round; validation; violations; warnings }` and `StoredReportRow = ReportRow & { attempts? }`. H defines the canonical `ReportAttempt` with the same name and shape, plus `ReportRow.attempts`, in `src/report/generate.ts`. At the H merge, replace the local copy with an import, and `StoredReportRow` becomes plain `ReportRow`. Note: `generate.ts` on main already exports a *different* `ReportAttempt` (`{round, output, validation}`), so H has to reshape or rename that one.
- `reportSink().save` keeps only the 4 validator fields per attempt, even if it is passed `output`.
- `JobHandler` signature changed to `(job, signal)`. `main.ts` compiles unchanged. Any other handler must accept the signal.
- `OpenRequest.severity` was replaced by `ruleIds`, a detector-internal type.
- Do not commit `package-lock.json` (none changed here).
