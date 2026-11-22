/**
 * The incident list row is the seam's IncidentSummary (v1.7): one request returns
 * every incident with its latest investigation and report digest.
 */
import type { IncidentSummary } from '../api.ts';

export type { IncidentSummary };

/**
 * The latest report exists but its top hypothesis could not be read (store sends null for a report that does not parse).
 * A passed report has passed V0 (schema), so a null top_hypothesis there means zero hypotheses, not unreadable.
 * A failed report with null stays ambiguous (docs/proposals/summary-report-parsed-flag.md).
 */
export const reportUnreadable = (s: IncidentSummary) => !!s.latest_report && s.latest_report.top_hypothesis === null && s.latest_report.validation === 'failed';
