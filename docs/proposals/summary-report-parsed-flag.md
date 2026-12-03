# Proposal: `IncidentSummary.latest_report.report_parsed`

**From:** main session (I merge) · 2026-11-22 · **Status:** v1.8: ACCEPTED as item 5 (and 6, newest-first investigations) of `docs/proposals/contracts-v1.8.md`; applied on `contracts/v1.8`.
**Touches:** `apps/traceops/src/seams.ts` (`IncidentSummary`). Frozen.

## Problem
In the v1.7 seam, `latest_report.top_hypothesis` is `null` in two different cases:
1. The stored report does not parse as `ReportApi`.
2. The report parses but has `hypotheses: []`. `ReportApi` allows an empty list, for example for `insufficient_evidence`.

The incident list cannot tell these cases apart, so it cannot say "Report unreadable" for case 1 and "No hypothesis" for case 2.

## Evidence
- Both stores derive `top_hypothesis` the same way: `parsed.success ? (parsed.data.hypotheses[0] ?? null) : null`. That is `apps/traceops/src/db/store.ts` (`listIncidentSummaries`) and `apps/traceops/src/api/memory-store.ts`.
- `/code-review` of `session/I-ui-api` found that a passed report with zero hypotheses showed "Report unreadable" next to "✓ Validated".
- The interim fix in `apps/web/src/lib/summaries.ts` (`2e7fcac`) works like this:
  - A report that passed V0 has parsed by definition, so `validation: 'passed'` with `null` now shows "No hypothesis".
  - The remaining ambiguity is `validation: 'failed'` with `null`. A failed report may still have parsed (a V3 failure, say) and have zero hypotheses, but the list shows "Report unreadable".
- On the real stack (17 stored reports, smoke on 2026-11-22) every report parses and has at least one hypothesis, so neither case occurs today.

## Proposed change
Add `report_parsed: boolean` to `latest_report`:
```ts
latest_report: {
  validation: 'passed' | 'failed';
  repair_attempted: boolean;
  report_parsed: boolean;          // v1.8: ReportApi.safeParse(report).success
  top_hypothesis: Report['hypotheses'][number] | null;  // null: !report_parsed, or zero hypotheses
} | null;
```
- Both stores set the field from the `safeParse` they already run, so the SQL does not change.
- The UI then shows "Report unreadable" iff `!report_parsed`. `reportUnreadable` drops its `validation === 'failed'` heuristic.
- Affected code: both stores, `apps/web/src/lib/summaries.ts`, `IncidentList.tsx`, `test/api/server.test.ts`, `test/db/store.test.ts` and `apps/web/test/list.test.tsx`.

## Related (same seam, same version bump if accepted)
- `InvestigationStore.listInvestigations` does not fix an order. Pg returns oldest first (`ORDER BY started_at, id`). The memory store returns newest first.
- The incident page used `[0]` as "latest", so on Pg a rerun incident showed its oldest run. `2e7fcac` fixed this by sorting in the page.
- v1.8 could state "newest first (`started_at DESC, id DESC`)" in the seam, matching `listIncidentSummaries`.
