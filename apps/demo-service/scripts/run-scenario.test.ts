import { describe, expect, it } from 'vitest';
import type { Incident } from '@traceops/contracts';
import { findRunIncident, followupsDone, resolvedUnderFault } from './run-scenario';

// spec J §5.6 / scenario-db-pool.md v1.8: S2 resolved_under_fault = incident resolved_at < rollback time.
describe('resolvedUnderFault', () => {
  const tRollbackS = Date.parse('2026-12-04T10:10:00.000Z') / 1000;
  it('S2: resolved before the rollback → true', () =>
    expect(resolvedUnderFault('S2', '2026-12-04T10:09:59.999Z', tRollbackS)).toBe(true));
  it('S2: resolved at the rollback → false', () =>
    expect(resolvedUnderFault('S2', '2026-12-04T10:10:00.000Z', tRollbackS)).toBe(false));
  it('S2: resolved after the rollback → false', () =>
    expect(resolvedUnderFault('S2', '2026-12-04T10:11:30.000Z', tRollbackS)).toBe(false));
  it('S2: never resolved → false', () => expect(resolvedUnderFault('S2', null, tRollbackS)).toBe(false));
  it('S2: no incident found → null (not measured, fails the gate)', () =>
    expect(resolvedUnderFault('S2', undefined, tRollbackS)).toBeNull());
  it('S2: no rollback time → null', () => expect(resolvedUnderFault('S2', '2026-12-04T10:09:00.000Z', null)).toBeNull());
  it('S1 → null', () => expect(resolvedUnderFault('S1', '2026-12-04T10:09:00.000Z', tRollbackS)).toBeNull());
  it('S2: resolved and rolled back in the same second, resolve first → true (rollback time kept to the ms)', () =>
    expect(resolvedUnderFault('S2', '2026-12-04T10:10:05.300Z', Date.parse('2026-12-04T10:10:05.800Z') / 1000)).toBe(true));
});

type Row = { incident: Pick<Incident, 'id' | 'service' | 'detected_at' | 'status' | 'resolved_at'> };
const row = (id: string, detected_at: string, service = 'demo-service'): Row =>
  ({ incident: { id, service, detected_at, status: 'open', resolved_at: null } });

describe('findRunIncident', () => {
  const since = '2026-12-04T10:00:00.000Z';
  it('picks the newest demo-service incident detected at or after the deploy', () => {
    const rows = [row('old', '2026-12-04T09:59:59.999Z'), row('a', '2026-12-04T10:00:00.000Z'), row('b', '2026-12-04T10:02:00.000Z'), row('other', '2026-12-04T10:05:00.000Z', 'shop')];
    expect(findRunIncident(rows, since)?.id).toBe('b');
  });
  it('undefined when there is none', () => expect(findRunIncident([row('old', '2026-12-04T09:00:00.000Z')], since)).toBeUndefined());
});

describe('followupsDone', () => {
  const resolvedAt = '2026-12-04T10:10:00.000Z';
  const inv = (trigger: string, status: string, started_at = '2026-12-04T10:10:05.000Z') => ({ trigger, status, started_at });
  it('false with no follow-up yet', () => expect(followupsDone([inv('auto', 'completed', '2026-12-04T10:01:00.000Z')], resolvedAt)).toBe(false));
  it('false while any investigation runs', () =>
    expect(followupsDone([inv('auto', 'completed'), inv('followup', 'running')], resolvedAt)).toBe(false));
  it('true once a follow-up of this episode exists and nothing runs', () =>
    expect(followupsDone([inv('auto', 'completed'), inv('followup', 'failed')], resolvedAt)).toBe(true));
  it('false when the only follow-up started before the latest resolve (an earlier episode)', () =>
    expect(followupsDone([inv('auto', 'completed', '2026-12-04T10:01:00.000Z'), inv('followup', 'completed', '2026-12-04T10:05:00.000Z')], resolvedAt)).toBe(false));
});
