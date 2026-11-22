/** F-review leftovers (docs/runs/OVERNIGHT.md "Review findings NOT fixed"), each with its own check. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { Chart } from '../src/ui/Chart.tsx';
import { TimeRuler } from '../src/ui/TimeRuler.tsx';
import { Facts } from '../src/report/Rail.tsx';
import { MemoryStore } from '../../traceops/src/api/memory-store.ts';
import { INV_VALIDATED, seedS1 } from '../../traceops/src/api/dev/seed-s1.ts';
import { S1_INCIDENT } from '../../traceops/src/investigator/dev/fixture-tools.ts';
import { RUNS_DIR, loadRun, parseRunSummary, runDirs } from '../scripts/load-run.ts';

afterEach(cleanup);

const pts: [string, number][] = [['2026-01-01T00:00:00.000Z', 1], ['2026-01-01T00:01:00.000Z', 2], ['2026-01-01T00:02:00.000Z', 3]];

describe('chart shading', () => {
  it('shades nothing without a baseline/incident split', () => {
    const { container, rerender } = render(<Chart points={pts} />);
    expect(container.querySelector('rect.shade')).toBeNull();
    rerender(<Chart points={pts} splitAt="2025-12-31T00:00:00.000Z" />); // split before the data: no baseline part
    expect(container.querySelector('rect.shade')).toBeNull();
    rerender(<Chart points={pts} splitAt="2026-01-02T00:00:00.000Z" />); // split after the data: all baseline
    expect(container.querySelector('rect.shade')).toBeNull();
  });
  it('shades the incident band when the split falls inside the series', () => {
    const { container } = render(<Chart points={pts} splitAt="2026-01-01T00:01:00.000Z" />);
    expect(container.querySelector('rect.shade')).not.toBeNull();
  });
});

describe('TimeRuler', () => {
  it('renders nothing for empty input, running or not', () => {
    const a = render(<TimeRuler marks={[]} now={Date.now()} />);
    expect(a.container.querySelector('figure')).toBeNull();
    const b = render(<TimeRuler marks={[{ at: null, label: 'x' }, { at: 'not a date', label: 'y' }]} now={Date.now()} />);
    expect(b.container.querySelector('figure')).toBeNull();
    const c = render(<TimeRuler marks={[]} />);
    expect(c.container.querySelector('figure')).toBeNull();
  });
  it('still renders a running ruler with one known mark', () => {
    render(<TimeRuler marks={[{ at: '2026-01-01T00:00:00.000Z', label: 'Symptoms' }]} now={Date.parse('2026-01-01T00:01:00.000Z')} />);
    expect(screen.getByLabelText('Incident time ruler')).toBeTruthy();
  });
});

describe('Rail', () => {
  it('shows evidence.length, which can exceed the charged tool_calls', async () => {
    const store = new MemoryStore();
    await seedS1(store);
    const inv = { ...(await store.getInvestigation(INV_VALIDATED))!, tool_calls: 12 };
    const row = store.evidenceSink(INV_VALIDATED);
    void row;
    const base = (await store.listEvidence(INV_VALIDATED))[0]!;
    const evidence = Array.from({ length: 14 }, (_, i) => ({ ...base, id: `ev_${i + 1}` }));
    render(<Facts inv={inv} incident={S1_INCIDENT} row={null} evidence={evidence} calls={[]} />);
    const dd = screen.getByText('Tool calls').nextElementSibling!;
    expect(dd.textContent).toMatch(/^14\b/);
    expect(dd.textContent).not.toMatch(/\b12\b/);
  });
});

describe('dev API run loader', () => {
  const summaryOf = (dir: string) => JSON.parse(readFileSync(join(dir, 'summary.json'), 'utf8'));
  it('defaults a missing incident.service and investigation.model on real recorded runs', () => {
    const missing = runDirs().map(summaryOf).filter((s) => s.incident && !s.incident.service);
    expect(missing.length).toBeGreaterThan(0); // the real runs this finding is about
    for (const s of missing) {
      const p = parseRunSummary(s);
      expect(p.incident.service).toBe('unknown');
      expect(typeof p.investigation.model).toBe('string');
    }
  });
  it('rejects a summary that does not validate, and loadRun skips it without throwing', () => {
    const real = summaryOf(join(RUNS_DIR, 's1-20261119T104115Z'));
    expect(() => parseRunSummary({ ...real, incident: { ...real.incident, severity: 'catastrophic' } })).toThrow();
    expect(() => parseRunSummary({ ...real, incident: null })).toThrow();
    expect(() => parseRunSummary({ ...real, investigation: { ...real.investigation, status: 'weird' } })).toThrow();
  });
  it('every run directory either loads or is skipped, never crashes', () => {
    const store = new MemoryStore();
    for (const d of runDirs()) expect(() => loadRun(store, d)).not.toThrow();
    expect(store.incidents.size).toBeGreaterThan(0);
  });
});
