/**
 * DEV ONLY: two incidents that each have an initial investigation and a follow-up after resolution.
 * Both run through the real investigate() pipeline over the S1 fixtures, so the validator decides each
 * report's validation. The categories are illustrative seed data, NOT evidence-backed conclusions:
 *
 *  - FOLLOWUP_REVISED: initial db_pool_exhaustion (validation failed) → follow-up cpu_saturation (validated). Banner expected.
 *  - FOLLOWUP_AGREES:  initial db_pool_exhaustion (validation failed) → follow-up db_pool_exhaustion (validated). No banner.
 */
import type { Incident } from '@traceops/contracts';
import { S1_INCIDENT, S1_INVESTIGATION_START } from '../../investigator/dev/fixture-tools.ts';
import type { MemoryStore } from '../memory-store.ts';
import { TOOL_TURNS, brokenReport, run, s1Report } from './seed-s1.ts';

export const FOLLOWUP_REVISED = { incident: '00000000-0000-4000-8000-0000000000c1', initial: '00000000-0000-4000-8000-0000000000c2', followup: '00000000-0000-4000-8000-0000000000c3' };
export const FOLLOWUP_AGREES = { incident: '00000000-0000-4000-8000-0000000000d1', initial: '00000000-0000-4000-8000-0000000000d2', followup: '00000000-0000-4000-8000-0000000000d3' };

/** Same report, with the two hypotheses swapped so the top category is cpu_saturation. */
function cpuTopReport() {
  const r = s1Report();
  const [a, b] = r.hypotheses;
  return { ...r, summary: 'SEED: illustrative CPU-first report.', hypotheses: [{ ...b!, id: 'hyp_1', confidence: 'medium' as const }, { ...a!, id: 'hyp_2', confidence: 'low' as const }] };
}

async function pair(store: MemoryStore, ids: typeof FOLLOWUP_REVISED, followReport: unknown, fingerprint: string): Promise<void> {
  const base = Date.parse(S1_INVESTIGATION_START);
  const incident: Incident = { ...S1_INCIDENT, id: ids.incident, fingerprint: fingerprint.repeat(64), status: 'resolved', resolved_at: new Date(base + 10 * 60_000).toISOString() };
  store.addIncident(incident);
  await run(store, ids.initial, [...TOOL_TURNS, { kind: 'structured', value: brokenReport() }, { kind: 'structured', value: brokenReport() }], { incident, trigger: 'auto' });
  await run(store, ids.followup, [...TOOL_TURNS, { kind: 'structured', value: followReport }], {
    incident, trigger: 'followup', follows: ids.initial, startedAt: new Date(base + 15 * 60_000).toISOString(),
  });
}

export async function seedFollowup(store: MemoryStore): Promise<void> {
  await pair(store, FOLLOWUP_REVISED, cpuTopReport(), 'c');
  await pair(store, FOLLOWUP_AGREES, s1Report(), 'd');
}
