import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryStore } from '../../traceops/src/api/memory-store.ts';
import { INV_UNVALIDATED, INV_VALIDATED, seedS1 } from '../../traceops/src/api/dev/seed-s1.ts';
import { App } from '../src/App.tsx';
import { repairFixed } from '../src/lib/repair.ts';
import type { ReportAttempt } from '../src/api.ts';
import { apiOver } from './helpers.ts';

afterEach(() => { cleanup(); window.location.hash = ''; });

const v = (rule: string, path: string, message: string) => ({ rule, path, message });
const round = (n: number, violations: ReturnType<typeof v>[]): ReportAttempt => ({ round: n, validation: violations.length ? 'failed' : 'passed', violations, warnings: [] });

describe('repairFixed', () => {
  it('lists first-round violations the repair round removed', () => {
    const fixed = repairFixed([round(0, [v('V0', 'summary', 'too long'), v('V3', 'timeline[0]', 'bare number')]), round(1, [v('V3', 'timeline[0]', 'bare number')])]);
    expect(fixed).toEqual([v('V0', 'summary', 'too long')]);
  });
  it('is null without exactly two attempts', () => {
    expect(repairFixed([])).toBeNull();
    expect(repairFixed([round(0, [v('V0', 'summary', 'x')])])).toBeNull();
  });
});

describe('repair view on the investigation page', () => {
  it('shows "repair fixed: [V0] …" for a passed report with 2 attempts, and nothing without attempts', async () => {
    const store = new MemoryStore();
    await seedS1(store);
    const row = (await store.getReport(INV_VALIDATED))!;
    store.reports.set(INV_VALIDATED, { ...row, repair_attempted: true, attempts: [round(0, [v('V0', 'summary', 'summary is 605 chars')]), round(1, [])] } as typeof row);
    window.location.hash = `#/investigations/${INV_VALIDATED}`;
    render(<App api={apiOver(store)} />);
    expect((await screen.findByTestId('repair-fixed')).textContent).toBe('repair fixed: [V0] summary is 605 chars');
    cleanup();
    // the seeded unvalidated run went through generateValidatedReport: 2 real attempts, the repair fixed nothing
    window.location.hash = `#/investigations/${INV_UNVALIDATED}`;
    render(<App api={apiOver(store)} />);
    expect((await screen.findByTestId('repair-fixed')).textContent).toMatch(/nothing \(the first round's violations are all still present\)/);
    cleanup();
    // a row stored before v1.7 reads back with attempts [] (migration 002 default): no repair line
    const old = (await store.getReport(INV_UNVALIDATED))!;
    store.reports.set(INV_UNVALIDATED, { ...old, attempts: [] });
    window.location.hash = `#/investigations/${INV_UNVALIDATED}`;
    render(<App api={apiOver(store)} />);
    await screen.findByTestId('validation');
    expect(screen.queryByTestId('repair-fixed')).toBeNull();
  });

  it('shows it on an unvalidated report too', async () => {
    const store = new MemoryStore();
    await seedS1(store);
    const row = (await store.getReport(INV_UNVALIDATED))!;
    store.reports.set(INV_UNVALIDATED, { ...row, attempts: [round(0, [v('V0', 'summary', 'long'), ...row.violations]), round(1, row.violations)] } as typeof row);
    window.location.hash = `#/investigations/${INV_UNVALIDATED}`;
    render(<App api={apiOver(store)} />);
    expect((await screen.findByTestId('repair-fixed')).textContent).toMatch(/^repair fixed: \[V0\] long$/);
  });
});
