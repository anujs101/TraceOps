/**
 * Phase 2 incident page: labelled investigations, the follow-up link, and the conclusion card
 * (pickConclusion over the latest episode, with a banner computed from categories).
 * Data: the dev follow-up seed (real investigate() pipeline over S1 fixtures; categories are seed data).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryStore } from '../../traceops/src/api/memory-store.ts';
import { FOLLOWUP_AGREES as AG, FOLLOWUP_REVISED as RV, seedFollowup } from '../../traceops/src/api/dev/seed-followup.ts';
import { App } from '../src/App.tsx';
import { apiOver } from './helpers.ts';

let store: MemoryStore;
beforeEach(async () => { store = new MemoryStore(); await seedFollowup(store); });
afterEach(() => { cleanup(); window.location.hash = ''; });

async function open(incident: string) {
  window.location.hash = `#/incidents/${incident}`;
  render(<App api={apiOver(store)} />);
  return screen.findByTestId('conclusion');
}
const banner = () => screen.queryByTestId('revised-banner');

describe('incident page: follow-up', () => {
  it('labels all three triggers: Initial, Follow-up after resolution, Manual', async () => {
    store.putInvestigation({ ...(await store.getInvestigation(RV.initial))!, id: '00000000-0000-4000-8000-0000000000c9', trigger: 'manual', started_at: '2026-12-31T00:00:00.000Z', finished_at: null, status: 'failed' });
    await open(RV.incident);
    expect(screen.getByTestId(`trigger-${RV.initial}`).textContent).toBe('Initial');
    expect(screen.getByTestId(`trigger-${RV.followup}`).textContent).toBe('Follow-up after resolution');
    expect(screen.getByTestId('trigger-00000000-0000-4000-8000-0000000000c9').textContent).toBe('Manual');
  });

  it('a follow-up row links to the investigation it follows; other rows have no link', async () => {
    await open(RV.incident);
    const link = screen.getByTestId(`follows-${RV.followup}`) as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe(`#/investigations/${RV.initial}`);
    expect(link.closest('tr')!.textContent).toMatch(/follows initial investigation/);
    expect(screen.queryByTestId(`follows-${RV.initial}`)).toBeNull();
    expect(document.body.textContent).not.toMatch(/checked/i);
  });
});

describe('incident page: conclusion', () => {
  it('conclusion = the validated follow-up, with the revised banner computed from the categories', async () => {
    const card = await open(RV.incident);
    expect(within(card).getByTestId('conclusion-category').textContent).toBe('CPU saturation');
    expect(banner()!.textContent).toBe('Revised after recovery: Connection pool exhaustion → CPU saturation');
    expect(card.textContent).toMatch(/follow-up after resolution investigation/);
  });

  it('banner is present iff the categories differ (agreeing pair: no banner)', async () => {
    const card = await open(AG.incident);
    expect(within(card).getByTestId('conclusion-category').textContent).toBe('Connection pool exhaustion');
    expect(banner()).toBeNull();
  });

  it('a failed follow-up does not override a validated initial report, and shows no banner', async () => {
    // initial validated (db pool), follow-up failed with a different top category
    const initialOk = (await store.getReport(AG.followup))!;
    const cpuFailed = (await store.getReport(RV.followup))!;
    store.reports.set(AG.initial, { ...initialOk, investigation_id: AG.initial });
    store.reports.set(AG.followup, { ...cpuFailed, investigation_id: AG.followup, validation: 'failed' });
    const card = await open(AG.incident);
    expect(within(card).getByTestId('conclusion-category').textContent).toBe('Connection pool exhaustion');
    expect(card.textContent).toMatch(/initial investigation/);
    expect(banner()).toBeNull();
  });

  it('only the latest episode counts: a validated report from before the incident started is ignored', async () => {
    // both episode reports failed; an older validated cpu report (previous episode) must not win
    const cpuOk = (await store.getReport(RV.followup))!;
    store.reports.set(AG.followup, { ...(await store.getReport(AG.initial))!, investigation_id: AG.followup }); // failed, db pool
    const old = '00000000-0000-4000-8000-0000000000d0';
    store.putInvestigation({ ...(await store.getInvestigation(AG.initial))!, id: old, started_at: '2026-11-01T00:00:00.000Z', finished_at: '2026-11-01T00:01:00.000Z' });
    store.reports.set(old, { ...cpuOk, investigation_id: old });
    const card = await open(AG.incident);
    expect(within(card).getByTestId('conclusion-category').textContent).toBe('Connection pool exhaustion');
    expect(banner()).toBeNull();
  });
});
