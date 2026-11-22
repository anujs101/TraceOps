# Proposal: an incident-summary read (seam + `GET /api/incidents/summary`)

**From:** main session (post-submission close-out) · 2026-11-22 · **Status:** APPLIED in `b3436b2` (contracts v1.7, merged `d3e71d5`)
**Touches:** `apps/traceops/src/seams.ts` (`InvestigationStore`). Frozen.

## Problem
The incident list (`apps/web/src/lib/summaries.ts`) has no summary endpoint, so it makes 1 + 2N requests: `listIncidents`, then for each incident `listInvestigations` and `getReport`. They run under one `Promise.all`, so a single failing report hides the whole list. Both were F-review findings (`docs/runs/OVERNIGHT.md`, "Review findings NOT fixed"). The list is also polled app-wide, so the cost repeats every poll.

## Proposed change
`seams.ts`:
```ts
export type IncidentSummary = {
  incident: Incident;
  latest: InvestigationRow | null;          // newest investigation, null if none
  latest_report: {
    validation: 'passed' | 'failed';
    repair_attempted: boolean;
    top_hypothesis: Report['hypotheses'][number] | null; // null if the stored report doesn't parse
  } | null;                                   // null while running or with no report
  investigation_count: number;
};
// InvestigationStore
listIncidentSummaries(): Promise<IncidentSummary[]>; // newest incident first
```
- Postgres (G): one query with `LATERAL` joins.
- API (I): `GET /api/incidents/summary`, routed before `/api/incidents/:id`. The memory store (I) implements the same method, and the UI switches to it.
- `top_hypothesis` comes from `ReportApi.safeParse(report)`, so a malformed stored report yields `null` instead of an error.

## Affected
- v1.7 commit: seam + throwing stubs in `PgInvestigationStore` and `memory-store.ts`, which keeps typecheck green.
- G: Postgres implementation.
- I: route, memory store, UI.
