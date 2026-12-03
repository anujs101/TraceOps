# Handoff: session/K-ui (spec `docs/specs/K-ui.md`)

## Done and verified
- `/verify` after the last code commit (`TRACEOPS_DATABASE_URL` inline for the app): typecheck clean in 4 workspaces; contracts 139/139, demo-service 16/16, app 623/623 with 0 skipped (+4 over the 619 baseline), web 74/74 (+7 over 67). Without the DB URL the app suite skips 93 tests, so a run without it is not valid.
- `/contract-check` → CONTRACTS UNCHANGED.
- Step 1: `src/api/dev/seed-followup.ts` (two pairs through the real investigate() pipeline); `seed-s1.ts` exports `run`, `TOOL_TURNS`, `s1Report`, `brokenReport` with options; `dev-server.ts` seeds it and honours `TRACEOPS_DEV_PORT`. 4 API tests.
- Step 2: `reportUnreadable = !report_parsed`; the validation heuristic is gone (`test/list.test.tsx`).
- Steps 3-4 (one commit): Initial / Follow-up after resolution / Manual labels; "follows <link>"; `lib/conclusion.ts` (`pickConclusion` imported, banner built from the two categories); `ConclusionCard`. 7 tests in `test/followup.test.tsx`.
- Screenshots, **seed data, not a live run** (dev API on :4100, UI on :5173, headless Chromium):
  - `docs/assets/phase2-followup-seed.png`: failed initial db_pool_exhaustion, validated follow-up cpu_saturation, banner "Revised after recovery: Connection pool exhaustion → CPU saturation".
  - `docs/assets/phase2-followup-agrees-seed.png`: follow-up agrees with the initial report, conclusion shown, no banner.
  - The category in the "revised" pair is illustrative: the validator passed the report, but cpu_saturation is not what the S1 evidence shows.

## Done, not verified
- The real screenshot on J's live S2 run (spec §6) is NOT done. `session/J-followup` is not merged and no stored run in `docs/runs/` has two investigations. Redo `docs/assets/phase2-followup.png` after J merges, via `apps/web/scripts/load-run.ts`.
- Nothing ran against Postgres-backed API data or a real follow-up job; the seed is in-memory.
- The seed screenshots do not carry a "seed" mark inside the image; only the filenames and this note say so.

## Not done
- Nothing else from the Build list. Out of scope: writing reports, LLM calls, follow-up logic (J).

## Deviations and proposals
- Proposals: none. Log: `docs/build-log/session-K-ui.md`.
- Spec step 1 said `putInvestigation` should accept `followup` / `follows_investigation_id`; it already did through `InvestigationRow`, so only the seed and tests were added.
- Steps 3 and 4 share one commit.
- Added `TRACEOPS_DEV_PORT` to `dev-server.ts` so the seeded dev API can run on 4100. The default stays 4000.
- Dev API (4100) and Vite (5173) were started for the screenshots. My `pkill` to stop them was denied, so they may still be running: stop them yourself.

## How to run it
- `TRACEOPS_DATABASE_URL=postgres://traceops:traceops@localhost:5432/traceops npm test`; `npm run typecheck`
- `TRACEOPS_DEV_PORT=4100 npx tsx apps/traceops/src/api/dev-server.ts`, then `VITE_API_TARGET=http://127.0.0.1:4100 npm run dev -w @traceops/web`
- Seed incidents: `…c1` (revised, banner), `…d1` (agrees, no banner).
