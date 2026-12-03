# Spec K: follow-up in the API and UI (phase 2)

**Branch:** `session/K-ui` · **Model:** Sonnet · **Owns:** `apps/traceops/src/api/`, `apps/traceops/test/api/`, `apps/web/`
**Starts from:** `main` after J merges. J's live S2 run in `docs/runs/` is K's real example of an incident with two investigations. Read `docs/contracts/README.md` (v1.8), `docs/proposals/contracts-v1.8.md` and `docs/proposals/summary-report-parsed-flag.md`.

## 1. Goal
The incident page shows the initial report and the follow-up together:
- each labelled
- the follow-up linked to the investigation it follows
- a conclusion computed by `pickConclusion`, with a "revised" banner when the top category changed

The incident list uses `report_parsed`.

## 2. Owns
The paths above. The detector, queue, db, app, tools, report and prompt code are read-only, and so are the contracts and `seams.ts`.

## 3. Contracts
- `seams.ts` v1.8:
  - `InvestigationRow.trigger` (`auto | manual | followup`)
  - `follows_investigation_id`
  - `IncidentSummary.latest_report.report_parsed`
  - `listInvestigations` newest first
- `scenario-db-pool.md` "Follow-up investigations": the conclusion rule is `pickConclusion` from `@traceops/contracts`. **Import it; do not reimplement it.**
- `detection.md` §4: the follow-up never sees the earlier report. The UI must not suggest that it "checked" the first report.

## 4. Inputs
- `@traceops/contracts`: `pickConclusion`, `ReportApi`.
- J's stored live S2 run (two investigations) via `apps/web/scripts/load-run.ts`, plus the dev memory store.

## 5. Build
1. **Memory store and dev seed** (`src/api/`):
   - `putInvestigation` accepts `followup` and `follows_investigation_id`.
   - Add a dev seed with a follow-up pair: an initial `db_pool_exhaustion` (failed validation), then a follow-up `cpu_saturation` (validated).
   - `report_parsed` and newest-first already landed in the contract commit. Add API tests that pin both.
2. **List** (`apps/web/src/lib/summaries.ts`, `IncidentList.tsx`): "Report unreadable" iff `!report_parsed`. Drop the `validation === 'failed'` heuristic.
3. **Incident page** (`IncidentPage.tsx`):
   - Investigations newest first, labelled **Initial** (`auto`), **Follow-up after resolution** (`followup`) and **Manual** (`manual`).
   - A follow-up shows "follows <link to the initial investigation>".
4. **Conclusion card** at the top of the incident page:
   - `pickConclusion` over the reports of the latest episode (investigations with `started_at ≥ incident.started_at`), showing its top hypothesis and validation status.
   - When the conclusion's top category differs from the episode's first report's top category: **"Revised after recovery: A → B"**.
   - The banner text is computed by code from the two categories. It is never taken from model text.
5. **The repair-fixed line and the existing views** keep working per investigation, unchanged.

**Tests, each named:**
- list: unreadable vs no hypothesis via `report_parsed`
- labels for all three triggers
- the follow-up link
- conclusion = validated follow-up
- a failed follow-up does not override a validated initial report, and shows no banner
- banner present iff the categories differ
- only the latest episode's reports are considered

## 6. Acceptance (show the output)
- **`/verify` green** in all 4 workspaces: 0 skipped, no test count below main's.
- **A screenshot** of the incident page on J's live S2 run (`run` skill), saved to `docs/assets/phase2-followup.png`.
- **`/contract-check`** → `CONTRACTS UNCHANGED`.

## 7. Out of scope
- Writing or editing reports, any LLM call, the follow-up logic itself (J), detection, tools, prompts, metric resolution, Tier 2.

## 8. Stop conditions
- The seam lacks something the page needs → write `docs/proposals/<topic>.md` and stop.
- The same approach fails twice → stop and ask.
