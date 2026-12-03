/**
 * The incident's conclusion (v1.8, scenario-db-pool.md "Follow-up investigations").
 * The rule itself is pickConclusion from @traceops/contracts; this file only builds its input
 * (the latest episode's finished reports) and derives the "revised" banner from categories.
 * Nothing here reads model text: the banner is computed from the two category values.
 */
import { pickConclusion, ReportApi } from '@traceops/contracts';
import type { Incident, InvestigationRow, ReportRow } from '../api.ts';

export type InvRow = { inv: InvestigationRow; report: ReportRow | null };
type Entry = { id: string; started_at: string; validation: 'passed' | 'failed'; row: InvRow; parsed: boolean; category: string | null };

export type Conclusion = {
  row: InvRow;
  /** false: the concluding report does not parse ("Report unreadable") */
  parsed: boolean;
  /** top hypothesis category of the concluding report; null if it has no hypothesis (or does not parse) */
  category: string | null;
  /**
   * Set iff both reports parse and the concluding report's top category differs from the episode's
   * first report's ("no hypothesis" = null counts as a value). `afterRecovery` is true only when the
   * concluding investigation is a follow-up: a manual re-run that revises is not "after recovery".
   */
  revised: { from: string | null; to: string | null; afterRecovery: boolean } | null;
};

const top = (r: ReportRow): { parsed: boolean; category: string | null } => {
  const p = ReportApi.safeParse(r.report);
  return p.success ? { parsed: true, category: p.data.hypotheses[0]?.category ?? null } : { parsed: false, category: null };
};

export function conclude(incident: Pick<Incident, 'started_at'>, rows: readonly InvRow[]): Conclusion | null {
  const start = Date.parse(incident.started_at);
  const episode: Entry[] = rows
    // completed only, like the parent rule (persistence.md §1 v1.8): a failed or cancelled run's report does not conclude
    .filter((r): r is InvRow & { report: ReportRow } => !!r.report && r.inv.status === 'completed' && Date.parse(r.inv.started_at) >= start)
    .map((r) => ({ id: r.inv.id, started_at: r.inv.started_at, validation: r.report.validation, row: r, ...top(r.report) }));
  const picked = pickConclusion(episode);
  if (!picked) return null;
  const first = [...episode].sort((a, b) => Date.parse(a.started_at) - Date.parse(b.started_at) || (a.id < b.id ? -1 : 1))[0]!;
  const revised = picked.parsed && first.parsed && picked.category !== first.category
    ? { from: first.category, to: picked.category, afterRecovery: picked.row.inv.trigger === 'followup' } : null;
  return { row: picked.row, parsed: picked.parsed, category: picked.category, revised };
}
