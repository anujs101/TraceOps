# Ownership: which branch may edit which paths

Enforced by `.claude/hooks/guard-paths.mjs` on every Edit/Write. The hook parses the **Owned paths** table below, so keep its format: one row per branch, paths in backticks, a trailing `/` means "this directory and everything under it".

## Always blocked
- `.env` (every branch)
- Frozen: `packages/contracts/`, `docs/contracts/`, `apps/traceops/src/seams.ts`. Editable only on a `contracts/*` branch, following the `contract-change` skill.

## Owned paths
| Branch | Session | May edit |
|---|---|---|
| `session/A-demo` | A: demo-service + infra | `infra/` `apps/demo-service/` |
| `session/B-tools` | B: tool adapters | `apps/traceops/src/tools/` `apps/traceops/test/tools/` `apps/traceops/package.json` |
| `session/C-detector` | C: detector, queue, database | `apps/traceops/src/detector/` `apps/traceops/src/queue/` `apps/traceops/src/db/` `apps/traceops/config/` `apps/traceops/test/detector/` `apps/traceops/test/queue/` `apps/traceops/test/db/` `apps/traceops/package.json` |
| `session/D-investigator` | D: investigator, API | `apps/traceops/src/investigator/` `apps/traceops/src/api/` `apps/traceops/test/investigator/` `apps/traceops/test/api/` `apps/traceops/package.json` |
| `session/E-deepseek` | E: DeepSeek adapter | `apps/traceops/src/llm/deepseek/` `apps/traceops/test/llm/deepseek/` `apps/traceops/package.json` |
| `session/F-ui` | F: web UI | `apps/web/` |
| `session/G-core` | G: detector, queue, db, app wiring (close-out, Opus) | `apps/traceops/src/detector/` `apps/traceops/src/queue/` `apps/traceops/src/db/` `apps/traceops/src/app/` `apps/traceops/test/detector/` `apps/traceops/test/queue/` `apps/traceops/test/db/` `apps/traceops/test/app/` `apps/demo-service/scripts/run-scenario.ts` `apps/traceops/package.json` |
| `session/H-tools-report` | H: tools, report generation, prompt (close-out, Sonnet) | `apps/traceops/src/tools/` `apps/traceops/src/report/` `apps/traceops/src/investigator/prompt.ts` `apps/traceops/test/tools/` `apps/traceops/test/report/` `apps/traceops/test/investigator/` `apps/traceops/package.json` |
| `session/I-ui-api` | I: read API + web UI (close-out, Sonnet) | `apps/traceops/src/api/` `apps/traceops/test/api/` `apps/web/` |
| `session/M-measure` | M: onset + resolution measurement, no LLM (phase 2, Sonnet) | `apps/demo-service/src/otel.ts` `apps/demo-service/scripts/measure/` `apps/demo-service/scripts/run-scenario.ts` `apps/demo-service/package.json` `docs/runs/` |
| `session/J-followup` | J: follow-up investigation, runner protocol (phase 2, Opus) | `apps/traceops/src/detector/` `apps/traceops/src/queue/` `apps/traceops/src/db/` `apps/traceops/src/app/` `apps/traceops/test/detector/` `apps/traceops/test/queue/` `apps/traceops/test/db/` `apps/traceops/test/app/` `apps/traceops/src/investigator/prompt.ts` `apps/traceops/test/investigator/` `apps/demo-service/scripts/run-scenario.ts` `apps/demo-service/scripts/run-scenario.test.ts` `apps/traceops/package.json` `docs/runs/` `docs/assets/` |
| `session/K-ui` | K: follow-up in API + UI (phase 2, Sonnet) | `apps/traceops/src/api/` `apps/traceops/test/api/` `apps/web/` |

**Every session branch** may also write `docs/proposals/`, `docs/build-log/`, `docs/handoff/` and `docs/assets/`. (The hook parses this line: keep it on one line, paths in backticks.)

**Any other branch** (`main`, `integration/*`): the main session, which may edit everything except the always-blocked paths.

## Shared files
- `apps/traceops/package.json`: B, C, D and E may **add** dependencies only. Expect a trivial merge; the root `package-lock.json` is regenerated with `npm install` at merge time, never hand-merged.
- Root `package.json`, `README.md`, `.github/`, `CLAUDE.md`, `.claude/`, `docs/specs/`, `docs/OWNERSHIP.md`: main session only. README and CI come after I merges.

## Merge order (Wave 2)
C → B → A → D → E. Run `contract-guardian` and `/code-review` on each branch before merging it.

## Merge order (close-out, v1.7)
Contracts v1.7 → G → H → I, then README + CI on main. G, H and I branch from main after v1.7. Specs: `docs/specs/G-core.md`, `H-tools-report.md`, `I-ui-api.md`.

## Merge order (phase 2, v1.8)
Contracts v1.8 (merged `a63572a`) → M → J → K → the phase 2 eval on main (`docs/runs/EVAL-phase2.md`, pre-registered in `bb96578`).
- M runs its measurement matrix unattended overnight, with nothing else running on the machine.
- J and K build only after M has finished, or on another day.
- J branches after M merges. K branches after J merges.
- M's `run-scenario.ts` change is limited to the `DROP_S` env (spec M §2); J then owns the runner. M's `docs/runs/` ownership covers its measurement output only. Never edit the pre-registration section of `EVAL-phase2.md`.
- Specs: `docs/specs/M-measure.md`, `J-followup.md`, `K-ui.md`.
