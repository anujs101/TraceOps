# Handoff: main (Phase 1 close-out done: G + H + I merged), 2026-11-22

## Done and verified
- **`/verify` on main `2e0231f`** (Postgres up, `TRACEOPS_DATABASE_URL` inline): typecheck clean in all 4 workspaces; contracts 131/131, demo-service 16/16, app 616/616, web 67/67; 0 skipped. VERIFIED.
- **I merged** as `1e698be` (`--no-ff` of `fix/I-ui-api`, which contains `session/I-ui-api`).
  - contract-guardian: MERGEABLE, 0 blockers.
  - /code-review: 3 important findings. 2 were fixed; the third (load-run crash, dev only) was logged in `docs/known-gaps.md`, along with the 5 nits.
  - Fixes in `2e7fcac`, each with a test that was red first:
    - The incident page now picks the newest investigation (Pg lists oldest first).
    - A passed report with zero hypotheses shows "No hypothesis".
    - Off the list page, the sidebar retries while it has no data.
- **Integration `2e0231f`:**
  - web uses H's `ReportAttempt` and the contract's `ValidationResult` violation type; the local types are gone.
  - `ReportRow.attempts` is required.
  - `repair.test.tsx` now covers the seeded 2-attempt run.
- **Real-stack smoke** (no LLM, no scenario run): an API-only launcher (Pg store + `startApi`, no detector or worker) on :4000 over compose Postgres, and Vite on :5173.
  - `GET /api/incidents/summary`: one request, 200, 17 rows.
  - Why 17: there are 19 scenario runs in `docs/runs/`, and the 2 invalid S2 attempts (`s2-20261119T132445Z`, `s2-20261119T134241Z`, CPU_ITER 300000) opened no incident. The 17 incident IDs in the run records equal the DB set exactly, with one investigation each.
  - Screenshots: `~/TraceOps-video/screens/phase1-01-incident-list.png` and `phase1-02-investigation.png` (a validated run, 33.5 s detection → report).

## Done, not verified
- "repair fixed" on real data. Every stored report predates v1.7, so `attempts = []`. No run has 2 attempts, and no screenshot of it exists. It is covered by jsdom tests only.
- The runner's live path (G) and the ~450-char summary target (H): no live run yet (see `docs/known-gaps.md`).

## Not done
- README.md and `.github/` CI (main-owned, next).

## Deviations and proposals
- `docs/proposals/summary-report-parsed-flag.md` (v1.8, PROPOSED, not applied):
  - adds `report_parsed` to `IncidentSummary.latest_report`
  - fixes the newest-first order of `listInvestigations` in the seam
- `docs/proposals/tools-log-volume-boundary.md` (PROPOSED, not applied).

## Compose DB: migrated to 002 by the smoke
`migrate()` applied `002_v1_7.sql` to the stored-runs DB. It adds `incidents.first_started_at` (backfilled from `started_at`, 0 nulls) and `reports.attempts` (default `[]`). Row counts were unchanged: 17 incidents, 17 investigations, 17 reports.

The backup taken before 002 is `~/TraceOps-video/db-before-002.dump`:
- pg_dump custom format, made with the container's own pg_dump 18. The host pg_dump is 14 and refuses a v18 server.
- Checked with `pg_restore --list`: 53 entries, TABLE DATA for all 8 tables.

To restore it:
```bash
docker exec -i traceops-postgres-1 pg_restore -U traceops -d traceops --clean --if-exists < ~/TraceOps-video/db-before-002.dump
```

## How to run it
```bash
docker compose -f infra/compose.yml up -d postgres
TRACEOPS_DATABASE_URL=postgres://traceops:traceops@localhost:5432/traceops npm test
npm run typecheck
```
The full app (`npm run start:env -w @traceops/app`) also starts the detector and worker. For a read-only UI over stored runs, start only the Pg store and `startApi` with no worker, so no job can spend tokens. Then run `npm run dev -w @traceops/web` and open `http://localhost:5173`. Vite binds IPv6 `localhost` only, so use `localhost`, not `127.0.0.1`.

## Branches
- These are merged and can be deleted: `session/G-core`, `session/H-tools-report`, `session/I-ui-api`, `fix/G-core`, `fix/H-tools-report`, `fix/I-ui-api`, `contracts/v1.7-closeout`.
- Worktrees `TraceOps-G`, `TraceOps-H` and `TraceOps-I` still exist.
- Nothing is pushed. No dependency changed in I, so the lockfile is untouched. The compose Postgres container is left running.
