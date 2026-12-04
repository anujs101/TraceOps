# Handoff: session/J-followup (2026-12-04, follow-up session)

## Done and verified
- §5.6 runner (`apps/demo-service/scripts/run-scenario.ts`), v1.8 steps 4–6:
  - step 4: drop to 6 rps until resolved, cap 480 s
  - step 5: roll back to `FAULT=none, 1.0.0`, at most 5 min
  - step 6: wait for follow-ups, at most 4 min
- S2 `resolved_under_fault` = `resolved_at < tRollback` (S1: null). It is a pure function, unit-tested in `scripts/run-scenario.test.ts` (12 tests, red on stubs, then green).
- `/verify` with Postgres: typecheck clean ×4; contracts 139/139, demo-service 62/62 (baseline 50), app 648/648, web 80/80, 0 skipped. **VERIFIED**
- `/contract-check`: CONTRACTS UNCHANGED.
- §6 live S2 run, DeepSeek, `docs/runs/s2-20261204T035626Z/`:
  - valid
  - resolved under the fault 110 s after the drop
  - `auto` then `followup` (follows the auto one), both completed and validated, both reports stored
- `docs/assets/phase2-followup.png`: a real screenshot of that incident page, showing both investigations.

## Done, not verified
- Nothing.

## Not done
- Nothing from spec §5/§6.

## Deviations and proposals
- None. The drop cap is 480 s (the contract value; user's choice) rather than "M max + 1 min" = 180 s.
- Result worth knowing (not a defect): both S2 reports rank `db_pool_exhaustion` high first. `gradeRun` gives misattributed for both; see `summary.json` → `investigations[].grade`.

## How to run it
```bash
TRACEOPS_DATABASE_URL=postgres://traceops:traceops@localhost:5432/traceops npm test
npx vitest run -w @traceops/demo-service scripts/run-scenario.test.ts
# live (needs the TraceOps API on :4000; the runner checks /api/health first):
npm run scenario -w apps/demo-service -- S2
```

## For the integrator
- Commits since main: 7ec6f4d (runner + test), 26bfc11 (run), 0813c4f (screenshot), plus this note. `package-lock.json` is untouched; nothing was pushed.
- The run folder keeps the `load-run.ts` format (top-level files = the auto investigation). The follow-up's files are `followup-*.json`, and `summary.json.investigations` lists both.
- M's `DROP_S` env is no longer read by the runner. `measure/run-matrix.sh` still sets it, so it is now a no-op there.
- For main, `docs/known-gaps.md`:
  - close the [K] "live-run screenshot is not done" item (lines ~91–92) and the "runner deferred" J item
  - mark the two committed screenshots as seed, pointing to `phase2-followup.png`
  - the K item "docs/assets/ is not in K's OWNERSHIP row" is resolved by efa0bc8
- `docs/OWNERSHIP.md` still names the hook `guard-paths.sh`; the file is `guard-paths.mjs`.
