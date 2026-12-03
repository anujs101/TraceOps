import type { InvestigationRow } from '../api.ts';

/** One label per v1.8 trigger, shared by the incident and investigation pages. */
export const TRIGGER_LABEL: Record<InvestigationRow['trigger'], string> = { auto: 'Initial', followup: 'Follow-up after resolution', manual: 'Manual' };

/** Never throws: a trigger value this UI does not know (a later contract version, a hand-loaded run) is shown as-is. */
export const triggerLabel = (t: string): string => (TRIGGER_LABEL as Record<string, string>)[t] ?? t;
