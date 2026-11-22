# Handoff: main (close-out, after G + H merges), 2026-11-22

## Done and verified
- `/verify` this turn on main `e22f667`, Postgres up, `TRACEOPS_DATABASE_URL` inline: typecheck clean in all 4 workspaces; tests contracts 131/131, demo-service 16/16, app 612/612, web 48/48; 0 skipped. VERIFIED.
- Contracts v1.7 (9 items) applied in `b3436b2`, merged `d3e71d5`. Index: `docs/proposals/contracts-v1.7.md`.
- Re-validation of all 17 stored reports under v1.7 is in `docs/runs/EVAL.md` ("Re-validated under v1.7"). `s1-20261119T104115Z` (shown as Validated in the video) and `s1-20261119T174053Z` flip from passed to failed (V3 timeline placeholders). Round 2 S1: 2/3 → 1/3. Round 3 is unchanged (S1 3/3, S2 0/3).
- G merged `6032bb9`, with review fixes in `5055a97`:
  - a lost lease closes its own row
  - `finishInvestigation` only updates a running row
  - `llm_calls` rows are kept after an abort
  - `/s1-run` reads the new summary path
- H merged `1118372`, with review fixes in `c3e5149`: the `log_volume` unit in the system prompt, and the V0 repair wording.
- Integration `e22f667`: `store.ts` imports H's `ReportAttempt`; end-to-end test generate → Pg save → `getReport`.
- contract-guardian and /code-review ran on G and on H. Every blocker was fixed, and each fix has a test that was red before the fix.

## Done, not verified
- The runner's live path (G) and the ~450-char summary target (H) have had no live scenario or LLM run, which was out of scope. Both are listed in `docs/known-gaps.md`.

## Not done
- Session I (`session/I-ui-api`) is still building and is not merged.
- README.md and `.github/` CI come after I merges (main-owned).

## Deviations and proposals
- `docs/proposals/tools-log-volume-boundary.md` (PROPOSED, not applied): the v1.7 `tools.md` §6 wording overstates `log_volume`'s `sum`.
- Contracts item 9 (V3 timeline placeholders) was enforced in the v1.7 commit itself, not by H.

## How to run it
```bash
docker compose -f infra/compose.yml up -d postgres
TRACEOPS_DATABASE_URL=postgres://traceops:traceops@localhost:5432/traceops npm test
npm run typecheck
```

## For the integrator (I merge)
- Run contract-guardian and /code-review on `session/I-ui-api`, fix blockers on `fix/I-ui-api`, merge `--no-ff`, then `/verify` with 0 skipped.
- At the I merge, make `ReportRow.attempts` required (`src/report/generate.ts`). Today it is optional only so other branches' literals compile.
- `MemoryStore.listIncidentSummaries` is a v1.7 stub that throws until I lands. The Postgres version (G) is done and is a single query.
- No dependency changed in G or H, so the lockfile is untouched. Regenerate it only if I adds dependencies.
- Branches `fix/G-core`, `fix/H-tools-report` and `contracts/v1.7-closeout` are merged and can be deleted. Nothing is pushed.
- The compose Postgres container (`traceops-postgres-1`) was left running.
