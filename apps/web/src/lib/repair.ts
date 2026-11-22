/** What the repair round fixed, from reports.attempts (persistence.md §1, v1.7). Display-only: reads stored validator results. */
import type { ReportAttempt, Violation } from '../api.ts';

const same = (a: Violation, b: Violation) => a.rule === b.rule && a.path === b.path;

/** Violations of the first round that the second round no longer has; null unless there are exactly 2 attempts. */
export function repairFixed(attempts: ReportAttempt[]): Violation[] | null {
  if (attempts.length !== 2) return null;
  const [first, second] = [...attempts].sort((a, b) => a.round - b.round) as [ReportAttempt, ReportAttempt];
  return first.violations.filter((v) => !second.violations.some((w) => same(v, w)));
}
