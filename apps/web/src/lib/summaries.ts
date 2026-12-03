/**
 * The incident list row is the seam's IncidentSummary (v1.7): one request returns
 * every incident with its latest investigation and report digest.
 */
import type { IncidentSummary } from '../api.ts';

export type { IncidentSummary };

/** The latest report exists but does not parse as ReportApi (v1.8 `report_parsed`; no heuristic on validation). */
export const reportUnreadable = (s: IncidentSummary) => !!s.latest_report && !s.latest_report.report_parsed;
