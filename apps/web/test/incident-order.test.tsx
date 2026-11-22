/**
 * The seam does not fix the order of listInvestigations, and the Pg store returns oldest first
 * (db/store.ts: ORDER BY started_at, id). The incident page must pick the newest run itself.
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryStore } from '../../traceops/src/api/memory-store.ts';
import { INV_FAILED, INV_VALIDATED, seedS1 } from '../../traceops/src/api/dev/seed-s1.ts';
import { S1_INCIDENT } from '../../traceops/src/investigator/dev/fixture-tools.ts';
import { App } from '../src/App.tsx';
import type { Api } from '../src/api.ts';
import { apiOver } from './helpers.ts';

const INC = 'inc_order';
const OLD = '00000000-0000-4000-8000-0000000000e1';
const NEW = '00000000-0000-4000-8000-0000000000e2';
const store = new MemoryStore();

beforeAll(async () => {
  await seedS1(store);
  store.addIncident({ ...S1_INCIDENT, id: INC, service: 'order-svc' });
  const failed = (await store.getInvestigation(INV_FAILED))!;
  const ok = (await store.getInvestigation(INV_VALIDATED))!;
  store.putInvestigation({ ...failed, id: OLD, incident_id: INC, started_at: '2026-01-01T00:00:00.000Z', finished_at: '2026-01-01T00:00:30.000Z' });
  store.putInvestigation({ ...ok, id: NEW, incident_id: INC, started_at: '2026-01-01T01:00:00.000Z', finished_at: '2026-01-01T01:00:40.000Z' });
  store.reports.set(NEW, { ...(await store.getReport(INV_VALIDATED))!, investigation_id: NEW });
});
afterEach(() => { cleanup(); window.location.hash = ''; });

/** Same data, oldest investigation first, as the Pg store returns it. */
const oldestFirst = (): Api => {
  const base = apiOver(store);
  return { ...base, listInvestigations: async (id) => [...(await base.listInvestigations(id))].sort((a, b) => a.started_at.localeCompare(b.started_at)) };
};

describe('incident page: latest investigation', () => {
  it('shows the newest run as the latest verdict when the API lists oldest first', async () => {
    window.location.hash = `#/incidents/${INC}`;
    render(<App api={oldestFirst()} />);
    const latest = await screen.findByRole('region', { name: 'Latest investigation' });
    await within(latest).findByText(/pool/i);
    expect(latest.textContent).not.toMatch(/failed/i);
    // the table lists newest first too
    const links = screen.getAllByRole('link', { name: /^Investigation / });
    expect(links[0]!.getAttribute('href')).toBe(`#/investigations/${NEW}`);
  });
});
