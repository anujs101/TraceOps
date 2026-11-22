# Proposal: contracts v1.7, the post-submission close-out bundle

**From:** main session · 2026-11-22 · **Status:** ACCEPTED by the user 2026-11-22 (plan approved with changes: item 9 kept; `incidents.first_started_at` added). **APPLIED in `b3436b2`** on `contracts/v1.7-closeout`, merged to main in `d3e71d5`. Re-validation: `docs/runs/EVAL.md` → "Re-validated under v1.7".

All open gaps that need a frozen file go into one bundle, applied as one commit, so the close-out sessions G, H and I all branch from a single contract version.

| # | Item | Frozen files | Source proposal | Implemented by |
|---|---|---|---|---|
| 1 | Reopen = new episode: job key `incident:<id>:reopen:<reopen_count>`; `started_at`/`detected_at` move to the new episode; new `incidents.first_started_at` (set on first open, never changed) | detection.md §4–§6, persistence.md §1/§1a/§2, `Incident` schema | `detection-reopen-job-key.md` (options A + B, with a first-start column) | G |
| 2 | `log_volume` range selector = step | tools.md §6 | `tools-step-size.md` | H |
| 3 | `reports.attempts`: validator result per round | persistence.md §1/§1a, evidence-and-report.md §4 | `report-attempt-violations.md` | G (db), H (report), I (UI) |
| 4 | Trailing `).` no longer turns a version string into a quantity | `quantities.ts` + tests | `quantities-trailing-punctuation.md` | contract commit |
| 5 | Summary: 600 kept; V0 message gives the length; `ReportApi.summary` description | `report.ts`, evidence-and-report.md §2 | `report-summary-length.md` | contract commit + H |
| 6 | `<tool_data>` wording matches the code (id in body) | tools.md §1 | `investigator-tool-data-wrapper.md` option (a) | docs only |
| 7 | DeepSeek specifics: open points replaced by verified facts | environment.md §4, §6 | `deepseek-selector-wiring.md` ("Also for main") | docs only |
| 8 | `IncidentSummary` + `InvestigationStore.listIncidentSummaries` | `seams.ts` | `api-incident-summary.md` | G (pg), I (route, memory store, UI) |
| 9 | V3: a timeline `{key}` must be bound by some observation's values | evidence-and-report.md §3 (V3) | `validator-timeline-placeholders.md` (looser option) | contract commit (validator + test) |

## What the contract commit itself changes in code (to keep /verify green)
- `packages/contracts`: items 1 (`Incident.first_started_at`), 4, 5, plus tests.
- `apps/traceops/src/db/migrations/002_v1_7.sql`: adds `incidents.first_started_at` (backfilled from `started_at`) and `reports.attempts`. The store's incident insert/select carries `first_started_at`. Nothing else in the store changes.
- `seams.ts`: item 8. `PgInvestigationStore` and `api/memory-store.ts` get stubs that throw `not implemented (session G/I)`.
- `apps/traceops/src/report/validator.ts`: item 9 (timeline placeholders → V3) with the proposal's test. It goes in the same commit so the contract and the validator never disagree, and so the re-validation below runs the full v1.7 rules.

## Re-validation
After the commit, every stored `docs/runs/*/report.json` is re-validated read-only under the v1.7 contract rules, and the result is written to `docs/runs/EVAL.md`. Stored reports are never edited.
