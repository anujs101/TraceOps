# Handoff: session/I-ui-api (spec `docs/specs/I-ui-api.md`)

## Done and verified
- `/verify` this turn, after the last code commit, `TRACEOPS_DATABASE_URL` inline: typecheck clean in 4 workspaces; contracts 131/131, demo-service 16/16, app 598/598 (+4), web 64/64 (+16); no FAIL/skipped lines.
- `/contract-check` → CONTRACTS UNCHANGED.
- Step 1: `GET /api/incidents/summary` (registered before `/:id`), `MemoryStore.listIncidentSummaries`; route tests incl. malformed report → `top_hypothesis: null`.
- Steps 2-3: list uses one summary request per poll; "Report unreadable" row; polling only on the list page; sidebar shows "Updated hh:mm:ss" (`test/list.test.tsx`).
- Step 4: "repair fixed: [V0] …" from `attempts` when there are 2 entries (`test/repair.test.tsx`).
- Step 5: chart shading, TimeRuler guard, `VITE_API_TARGET` via `loadEnv` + 127.0.0.1 proxy, dev-API run validation, Rail shows `evidence.length`, `apps/web/.env.example` (`test/leftovers.test.tsx`, `test/config.test.ts`).

## Done, not verified
- Nothing was run against the real app, Postgres-backed API or a browser; no screenshots taken. All UI checks are jsdom tests over the seeded memory store.
- `BoundValue`: already a single declaration; covered only by typecheck.

## Not done
- None of the spec's Build list. Not in scope: Pg summary query (G), README/CI.

## Deviations and proposals
- Proposals: none. Log: `docs/build-log/session-I-ui-api.md`.
- Spec asked for `I-core.md` / `session-I-core.md`; used `I-ui-api.md` / `session-I-ui-api.md` (user confirmed).
- Steps 2 and 3 share one commit (both touch `App.tsx`).

## How to run it
- `TRACEOPS_DATABASE_URL=postgres://traceops:traceops@localhost:5432/traceops npm test`; `npm run typecheck`
- Dev API: `npm run dev:api:run -w @traceops/web`, then `VITE_API_TARGET=http://127.0.0.1:4100 npm run dev -w @traceops/web`

## For the integrator
- `ReportAttempt` / `ReportRowView` in `apps/web/src/api.ts` are local views; swap for H's import. H's type is `{round, output, validation: ValidationResult}`, `persistence.md` §1 says `{round, validation, violations, warnings}`; the UI reads both shapes.
- Seam limit: `top_hypothesis: null` can't tell an unparseable report from a valid one with zero hypotheses, so both show "Report unreadable".
- The web UI needs G's Pg `listIncidentSummaries` for a real stack; the memory store implements it for tests/dev.
- `package-lock.json` untouched; no dependency added. Nothing pushed.
