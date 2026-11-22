# Spec H: tools, report generation, prompts (close-out)

**Branch:** `session/H-tools-report` · **Model:** Sonnet · **Owns:** `apps/traceops/src/tools/`, `apps/traceops/src/report/`, `apps/traceops/src/investigator/prompt.ts`, `apps/traceops/test/{tools,report,investigator}/` (+ dependency additions in `apps/traceops/package.json`)
**Starts from:** `main` after the contracts v1.7 merge. Read `docs/contracts/README.md` (v1.7 amendments) and `docs/proposals/contracts-v1.7.md` first.

## 1. Goal
- `log_volume` counts every line in its window.
- Backend timeouts follow tools.md §1.
- Each report round's validator result is kept.
- The model is told the summary budget.

## 2. Owns
The paths above. Everything else is read-only. In `src/investigator/`, only `prompt.ts` (and `test/investigator/`) is yours; `investigate.ts` is not.

## 3. Contracts
- `tools.md` §6: `log_volume` LogQL uses `[${step_s}s]`, and the output is "lines per `step_s`".
- `tools.md` §1: retries are for network errors only, and the budget rules from v1.5/v1.6 still hold.
- `evidence-and-report.md` §2 (summary ≤ 600 chars, the `ReportApi.summary` description), §3 (V3 incl. timeline placeholders, already enforced by the v1.7 commit), §4 (one repair round; each round's validator result is stored in `reports.attempts`).
- `persistence.md` §1: `reports.attempts` = `[{round, validation, violations, warnings}]`, validator output only, never earlier report text.

## 4. Inputs
- `@traceops/contracts`: `LIMITS`, the tool schemas, `Report`, `ReportApi`, `findUnboundQuantities`.
- `src/report/generate.ts`: `ReportOutcome.attempts` (already in memory). `src/report/repair-prompt.ts`.
- `packages/contracts/fixtures/S1`, `S2` for tool replays; the 17 stored `docs/runs/*/report.json` for validator and prompt tests (read-only).

## 5. Build
1. **`log_volume`** (`src/tools/render.ts` `renderVolumeQuery`): range selector `[${step}s]`, wording "lines per step_s". Update `test/tools/render.test.ts:82` and `tools.test.ts:141`, and add a 60-min window case asserting `[120s]`.
2. **Timeouts** (no contract change): a backend timeout is not retried as a network error. The test must show the worst case falls from about 10 s to a single timeout.
3. **`attempts`**: `ReportRow.attempts` is filled from `ReportOutcome.attempts` in `generateValidatedReport`. Test: a repair run gives 2 entries in round order, and none of them holds report text.
4. **Summary budget**:
   - `prompt.ts` asks for a summary of at most about 450 characters (soft target; 600 is the hard V0 limit).
   - The `repair-prompt.ts` V0 explanation tells the model to use the length given in the violation message.
   - The cause-hint banned-word test (`test/investigator/prompt.test.ts`) must stay unchanged and green.

## 6. Acceptance (show the output)
- `/verify` green in all 4 workspaces, **0 skipped**, no count below main's.
- The S1/S2 fixture replays are unchanged at step 60 (the query is the same as `[1m]`).
- A test per §5 item, each failing before the change.
- `/contract-check` → `CONTRACTS UNCHANGED`.
- **No live runs** (Groq/DeepSeek) unless the user asks.

## 7. Out of scope
- the detector, queue, db and app (G)
- API and UI (I)
- `src/llm/`
- `investigate.ts`
- any S2-specific or cause-hinting prompt text
- changing the validator rules (they are contract)
- Tier 2

## 8. Stop conditions
- Anything needs a frozen file (including a validator rule change) → write `docs/proposals/<topic>.md` and stop.
- A prompt change would need cause hints → stop.
- The same approach fails twice → stop and ask.
