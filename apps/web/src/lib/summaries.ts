/**
 * The incident list row is the seam's IncidentSummary (v1.7): one request returns
 * every incident with its latest investigation and report digest.
 */
import type { IncidentSummary } from '../api.ts';

export type { IncidentSummary };

/** The latest report exists but its top hypothesis could not be read (store sends null for a report that does not parse). */
export const reportUnreadable = (s: IncidentSummary) => !!s.latest_report && s.latest_report.top_hypothesis === null;
