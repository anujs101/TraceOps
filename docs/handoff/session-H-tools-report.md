# Handoff: session/H-tools-report

## Done and verified
- `/verify` this turn, DB URL inline: typecheck pass in 4 workspaces; tests contracts 131/131, demo-service 16/16, app 599/599, web 48/48; no skipped lines. Baselines (110 / 96) not undercut.
- `/contract-check` → CONTRACTS UNCHANGED.
- Step 1 (1fe93f5): `renderVolumeQuery(service, stepS)` renders `[${stepS}s]`; description says "per step_s". Tests: render.test.ts (`[60s]`, `[120s]` case), tools.test.ts.
- Step 2 (d3eee4f): a backend timeout is no longer retried; only network errors retry once. Test: one hang, n=1, elapsed < 2 timeouts (failed before the change).
- Step 3 (5f7a8d8): `ReportRow.attempts?: ReportAttempt[]` filled by `generateValidatedReport`; tests for 2 rounds in order, 1 on first-pass, no report text (failed before).
- Step 4 (ccba157): report prompt asks for ~450 chars (600 hard); V0 repair rule points at the length in the violation message. Both tests failed before. Cause-hint banned-word test untouched and green.
- Spec item 9 (V3 timeline placeholders) was already in validator.ts; test `s1-20261119T104115Z` exists in test/report/validator-v1.7.test.ts.

## Done, not verified
- No live Groq/DeepSeek runs (not asked). The effect of the 450-char prompt on real summary lengths is untested.
- The 17 stored `docs/runs/*/report.json` were not re-run against the new prompt (prompt text only affects live generation).

## Not done
- Nothing from the spec's Build list (items 1–4). Persisting `attempts` to the DB is G's (see below).

## Deviations and proposals
- No proposals; no frozen file touched.
- Spec file `H-core.md` doesn't exist; used `H-tools-report.md`. Log is `docs/build-log/session-H-tools-report.md`.
- S1/S2 replays now render `[60s]` instead of `[1m]` (same semantics, fixture bodies unchanged).

## How to run it
- `npm run typecheck`
- `TRACEOPS_DATABASE_URL=postgres://traceops:traceops@localhost:5432/traceops npm test`
- `npm test -w @traceops/app -- test/tools test/report test/investigator`

## For the integrator
- `ReportAttempt` is defined and exported canonically in `apps/traceops/src/report/generate.ts` as `{round, validation: 'passed'|'failed', violations, warnings}`. G and I carry identical local placeholders; replace them with an import from this file at merge.
- The old in-memory type with `output` was renamed `ReportRound` (`ReportOutcome.attempts: ReportRound[]`).
- `ReportRow.attempts` is optional in the type so other branches' `ReportRow` literals still compile; `generateValidatedReport` always sets it. Consider making it required after merge.
- `src/db/store.ts` `reportSink` (G) must write `row.attempts` to `reports.attempts`; H does not touch it.
- `package-lock.json` was not committed. Nothing pushed.
