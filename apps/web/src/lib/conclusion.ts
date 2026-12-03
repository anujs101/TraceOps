/**
 * The incident's conclusion (v1.8, scenario-db-pool.md "Follow-up investigations").
 * The rule itself is pickConclusion from @traceops/contracts; this file only builds its input
 * (the latest episode's finished reports) and derives the "revised" banner from categories.
 * Nothing here reads model text: the banner is computed from the two category values.
 */
import { pickConclusion, ReportApi } from '@traceops/contracts';
import type { Incident, InvestigationRow, ReportRow } from '../api.ts';

export type InvRow = { inv: InvestigationRow; report: ReportRow | null };
type Entry = { id: string; started_at: string; validation: 'passed' | 'failed'; row: InvRow; category: string | null };

export type Conclusion = {
  row: InvRow;
  /** top hypothesis category of the concluding report; null if it does not parse or has no hypothesis */
  category: string | null;
  /** set iff the concluding report's top category differs from the episode's first report's top category */
  revised: { from: string; to: string } | null;
};

const topCategory = (r: ReportRow): string | null => {
  const p = ReportApi.safeParse(r.report);
  return p.success ? p.data.hypotheses[0]?.category ?? null : null;
};

export function conclude(incident: Pick<Incident, 'started_at'>, rows: readonly InvRow[]): Conclusion | null {
  const start = Date.parse(incident.started_at);
  const episode: Entry[] = rows
    .filter((r): r is InvRow & { report: ReportRow } => !!r.report && r.inv.status !== 'running' && Date.parse(r.inv.started_at) >= start)
    .map((r) => ({ id: r.inv.id, started_at: r.inv.started_at, validation: r.report.validation, row: r, category: topCategory(r.report) }));
  const picked = pickConclusion(episode);
  if (!picked) return null;
  const first = [...episode].sort((a, b) => Date.parse(a.started_at) - Date.parse(b.started_at) || (a.id < b.id ? -1 : 1))[0]!;
  const revised = picked.category && first.category && picked.category !== first.category ? { from: first.category, to: picked.category } : null;
  return { row: picked.row, category: picked.category, revised };
}
