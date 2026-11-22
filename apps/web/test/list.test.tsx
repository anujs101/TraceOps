/**
 * Incident list over the v1.7 summary endpoint: one request per poll, one bad report degrades only its row,
 * and polling is limited to the list page. Data is the seeded S1 store (real investigate() output).
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryStore } from '../../traceops/src/api/memory-store.ts';
import { INV_VALIDATED, seedS1 } from '../../traceops/src/api/dev/seed-s1.ts';
import { S1_INCIDENT } from '../../traceops/src/investigator/dev/fixture-tools.ts';
import { App } from '../src/App.tsx';
import type { Api } from '../src/api.ts';
import { apiOver } from './helpers.ts';

const BAD_INCIDENT = 'inc_bad_report';
const BAD_INV = '00000000-0000-4000-8000-00000000bad1';
const store = new MemoryStore();

beforeAll(async () => {
  await seedS1(store);
  // a second incident whose stored report does not parse as ReportApi
  store.addIncident({ ...S1_INCIDENT, id: BAD_INCIDENT, service: 'broken-report-svc', detected_at: '2026-01-01T00:00:00.000Z' });
  store.putInvestigation({ ...(await store.getInvestigation(INV_VALIDATED))!, id: BAD_INV, incident_id: BAD_INCIDENT });
  store.reports.set(BAD_INV, { ...(await store.getReport(INV_VALIDATED))!, investigation_id: BAD_INV, report: { nonsense: true } });
});
afterEach(() => { cleanup(); window.location.hash = ''; });

/** An Api over the store that counts every call by method name. */
function counted() {
  const calls: Record<string, number> = {};
  const base = apiOver(store);
  const api = Object.fromEntries(Object.entries(base).map(([k, fn]) => [k, (...a: unknown[]) => { calls[k] = (calls[k] ?? 0) + 1; return (fn as (...x: unknown[]) => unknown)(...a); }])) as unknown as Api;
  return { api, calls };
}

describe('incident list (summary endpoint)', () => {
  it('renders every row when one report is malformed; only that row says "report unreadable"', async () => {
    window.location.hash = '#/';
    render(<App api={apiOver(store)} />);
    const bad = await screen.findByTestId(`inc-${BAD_INCIDENT}`);
    expect(within(bad).getByText('Report unreadable')).toBeTruthy();
    const good = screen.getByTestId(`inc-${S1_INCIDENT.id}`);
    expect(good.textContent).toMatch(/Investigating…/);
    expect(good.textContent).not.toMatch(/Report unreadable/);
  });

  it('costs one request per poll (no per-incident reads)', async () => {
    const { api, calls } = counted();
    window.location.hash = '#/';
    render(<App api={api} />);
    await screen.findByTestId(`inc-${BAD_INCIDENT}`);
    // S1's latest investigation is running, so the list re-polls every 2 s
    await waitFor(() => expect(calls.listIncidentSummaries).toBeGreaterThanOrEqual(2), { timeout: 5000 });
    expect(calls.listIncidents ?? 0).toBe(0);
    expect(calls.listInvestigations ?? 0).toBe(0);
    expect(calls.getReport ?? 0).toBe(0);
  }, 10_000);
});

describe('polling scope and sidebar freshness', () => {
  it('does not poll summaries off the list page, and the sidebar says when it was loaded', async () => {
    const { api, calls } = counted();
    window.location.hash = `#/incidents/${S1_INCIDENT.id}`;
    render(<App api={api} />);
    expect(await screen.findByTestId('loaded-at')).toBeTruthy();
    expect(screen.getByTestId('loaded-at').textContent).toMatch(/^Updated \d\d:\d\d:\d\d/);
    expect(calls.listIncidentSummaries).toBe(1);
    await new Promise((r) => setTimeout(r, 2600)); // longer than the 2 s running-poll interval
    expect(calls.listIncidentSummaries).toBe(1);
  }, 10_000);
});
