# Spec I: read API + web UI (close-out)

**Branch:** `session/I-ui-api` · **Model:** Sonnet · **Owns:** `apps/traceops/src/api/`, `apps/traceops/test/api/`, `apps/web/`
**Starts from:** `main` after the contracts v1.7 merge. Read `docs/contracts/README.md` (v1.7 amendments) and `docs/proposals/contracts-v1.7.md` first.

## 1. Goal
- The incident list costs one request per poll.
- One bad report no longer hides the list.
- The F-review leftovers are closed.
- The UI shows what a repair round fixed.

## 2. Owns
The paths above. Everything else is read-only. README.md and `.github/` are main-owned and come after I merges.

## 3. Contracts
- `seams.ts`: `IncidentSummary`, `InvestigationStore.listIncidentSummaries`.
- `evidence-and-report.md` §5 (UI requirements), §4 (`reports.attempts`).
- `environment.md` §1 ports: API 4000, UI 5173.
- Secrets: env var **names** only. Never read or print `.env` (CLAUDE.md rule 4).

## 4. Inputs
- `src/api/server.ts`, `src/api/memory-store.ts` (holds the v1.7 throwing stub), `src/api/dev/`.
- `apps/web/src/lib/summaries.ts` (the N+1), `apps/web/src/api.ts`.
- `docs/runs/OVERNIGHT.md` "Review findings NOT fixed".

## 5. Build
1. **Route**: `GET /api/incidents/summary` → `store.listIncidentSummaries()`. Registered before `/api/incidents/:id`. The memory store implements the method.
2. **UI list**: uses the summary endpoint (one request per poll). A malformed report shows that row as "report unreadable", and the rest of the list renders.
3. **Repair view**: show "repair fixed: [V0] …" from `ReportRow.attempts` when there are 2 entries.
4. **F leftovers**:
   - limit the app-wide polling to the pages that need it
   - no chart shading without a baseline/incident split
   - `TimeRuler` empty-input guard
   - `VITE_API_TARGET` from env
   - dev API on :4100 validates run summaries (and handles missing `incident.service`/`investigation.model`)
   - one `BoundValue` declaration
   - vite proxy → `127.0.0.1`
   - document the dev env vars in `apps/web/README` or `apps/web/.env.example` (names only)
   - Rail shows `evidence.length` (can exceed `tool_calls` since v1.6)

## 6. Acceptance (show the output)
- `/verify` green in all 4 workspaces, **0 skipped**, no count below main's.
- Route tests: `/summary` isn't swallowed by `/:id`; malformed report → `top_hypothesis: null`.
- A web test proving the list renders when one report is malformed, and one proving one request per poll.
- Every F leftover has a test or a screenshot.
- `/contract-check` → `CONTRACTS UNCHANGED`.

## 7. Out of scope
- any backend change outside `src/api/` (the Pg summary query is G's)
- tools, validator and prompts (H)
- README.md, `.github/` and CI (main, after I merges)
- new pages or a redesign
- Tier 2

## 8. Stop conditions
- Needs a frozen file or a new store method → write `docs/proposals/<topic>.md` and stop.
- The same approach fails twice → stop and ask.
