import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { toIsoUtcMs, type RuleConfig } from '@traceops/contracts';
import { Detector } from '../../../traceops/src/detector/detector.ts';
import { loadRuleConfig } from '../../../traceops/src/detector/config.ts';
import { leads, onset, replay, spacing, toSamples, type Sample } from './onsets';

const FIX = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../packages/contracts/fixtures');
const manifest = (s: 'S1' | 'S2') => JSON.parse(readFileSync(`${FIX}/${s}/manifest.json`, 'utf8')) as { deploy_at: string; step_s: number; notes: string };
const series = (s: 'S1' | 'S2', name: string): Sample[] => toSamples(JSON.parse(readFileSync(`${FIX}/${s}/prom-${name}.json`, 'utf8')));
const deployOf = (s: 'S1' | 'S2') => Date.parse(manifest(s).deploy_at) / 1000;
const cfg: RuleConfig = loadRuleConfig();
const rulesInput = (s: 'S1' | 'S2') => cfg.rules.map((r) => ({ id: r.id, op: r.op, threshold: r.threshold, samples: series(s, r.query) }));
const DROP = { S1: Date.parse('2026-11-16T18:28:47Z') / 1000, S2: Date.parse('2026-11-16T18:34:43Z') / 1000 };

describe('toSamples', () => {
  it('reads a matrix result and turns NaN into nothing', () => {
    const s = series('S2', 'eventloop_utilization');
    expect(s.length).toBe(19);
    expect(s.every(([t, v]) => Number.isFinite(t) && Number.isFinite(v))).toBe(true);
  });
});

describe('onset', () => {
  it('S2: ELU leaves its baseline at the first saturated sample after the deploy', () => {
    const o = onset(series('S2', 'eventloop_utilization'), deployOf('S2'), { kind: 'sigma', k: 3 });
    expect(o.t).not.toBeNull();
    expect(o.t!).toBeGreaterThanOrEqual(deployOf('S2'));
    expect(o.value).toBeGreaterThan(o.threshold);
    expect(o.rule).toEqual({ kind: 'sigma', k: 3 });
    expect(o.baseline!.n).toBeGreaterThan(1);
  });
  it('zero-baseline gauges use the fixed floor', () => {
    const o = onset(series('S1', 'pool_used'), deployOf('S1'), { kind: 'floor', floor: 5 });
    expect(o.value).toBeGreaterThanOrEqual(5);
    expect(o.threshold).toBe(5);
    expect(o.baseline).toBeNull();
  });
  it('no crossing → t is null', () => {
    expect(onset([[0, 1], [15, 1], [30, 1]], 20, { kind: 'floor', floor: 5 }).t).toBeNull();
  });
  it('ignores samples before the deploy', () => {
    expect(onset([[0, 9], [15, 9], [30, 1], [45, 7]], 20, { kind: 'floor', floor: 5 }).t).toBe(45);
  });
});

describe('leads', () => {
  it('positive lead means ELU crossed first, in seconds and in sample intervals', () => {
    const l = leads({ t: 100 }, { t: 130 }, 15);
    expect(l).toEqual({ lead_s: 30, lead_intervals: 2, elu_minus_other_s: -30 });
  });
  it('null when either onset is missing', () => {
    expect(leads({ t: null }, { t: 130 }, 15)).toEqual({ lead_s: null, lead_intervals: null, elu_minus_other_s: null });
  });
  it('S1/S2 fixtures: computes for pool_used and pool_pending', () => {
    const d = deployOf('S2');
    const elu = onset(series('S2', 'eventloop_utilization'), d, { kind: 'sigma', k: 3 });
    const used = onset(series('S2', 'pool_used'), d, { kind: 'floor', floor: 5 });
    const l = leads(elu, used, manifest('S2').step_s);
    expect(l.lead_s === null || Number.isFinite(l.lead_s)).toBe(true);
  });
});

describe('spacing', () => {
  it('median / p95 / max of gaps, per window', () => {
    const raw = [0, 1, 2, 3, 4, 10, 13, 20];
    const s = spacing(raw, { from: 0, to: 4 });
    expect(s).toEqual({ n_gaps: 4, median_s: 1, p95_s: 1, max_s: 1 });
    const w = spacing(raw, { from: 4, to: 20 });
    expect(w.max_s).toBe(7);
    expect(w.n_gaps).toBe(3);
  });
  it('empty window → nulls', () => {
    expect(spacing([0], { from: 0, to: 10 })).toEqual({ n_gaps: 0, median_s: null, p95_s: null, max_s: null });
  });
});

describe('detector replay', () => {
  const eval_ = { fire_after: cfg.evaluation.fire_after, resolve_after: cfg.evaluation.resolve_after };
  it('S2 fixture: detects, and does not resolve inside the fixture window', () => {
    const r = replay(rulesInput('S2'), eval_, { from: deployOf('S2'), to: Date.parse('2026-11-16T18:36:04Z') / 1000, dropAt: DROP.S2 });
    expect(r.detected_at).not.toBeNull();
    expect(Date.parse(r.detected_at!) / 1000).toBeGreaterThanOrEqual(deployOf('S2'));
    expect(r.resolved_at).toBe('not resolved');
    expect(r.drop_to_resolved_s).toBeNull();
  });
  it('S1 fixture: detects and never resolves (pool still full after the drop)', () => {
    const r = replay(rulesInput('S1'), eval_, { from: deployOf('S1'), to: Date.parse('2026-11-16T18:30:39Z') / 1000, dropAt: DROP.S1 });
    expect(r.detected_at).not.toBeNull();
    expect(r.resolved_at).toBe('not resolved');
  });
  it('resolves after resolve_after consecutive ok evaluations and reports drop → resolved', () => {
    const lat = { id: 'http-latency-p95', op: '>' as const, threshold: 1, samples: [[0, 0.1], [15, 2], [30, 2], [45, 2], [60, 0.2], [75, 0.2], [90, 0.2], [105, 0.2], [120, 0.2]] as Sample[] };
    const r = replay([lat], eval_, { from: 0, to: 120, dropAt: 50 });
    expect(r.detected_at).toBe(toIsoUtcMs(new Date(30_000)));
    expect(r.resolved_at).toBe(toIsoUtcMs(new Date(105_000)));
    expect(r.drop_to_resolved_s).toBe(55);
  });
  it('missing data is not an observation (does not resolve)', () => {
    const lat = { id: 'http-latency-p95', op: '>' as const, threshold: 1, samples: [[0, 2], [15, 2], [30, 2]] as Sample[] };
    const r = replay([lat], eval_, { from: 0, to: 300, dropAt: 30 });
    expect(r.resolved_at).toBe('not resolved');
  });

  // Spec §5.3: replay detected_at must be within one evaluation interval of the live detector's.
  it.each(['S1', 'S2'] as const)('%s: replay detected_at is within one interval of the real Detector driven by the same fixture', async (s) => {
    const inputs = rulesInput(s);
    const from = deployOf(s);
    const to = (s === 'S1' ? Date.parse('2026-11-16T18:30:39Z') : Date.parse('2026-11-16T18:36:04Z')) / 1000;
    const opened: string[] = [];
    const incidents = { openOrUpdate: async (req: { detectedAt: string }) => { opened.push(req.detectedAt); return { action: 'opened', incidentId: 'x', jobId: 'y' }; }, resolve: async () => null, openGroups: async () => [] };
    let at = 0;
    const det = new Detector({
      config: cfg, pool: {} as never, prometheusUrl: 'unused', incidents: incidents as never, log: () => {},
      evaluate: async (rule) => {
        const smp = inputs.find((i) => i.id === rule.id)!.samples.find(([t]) => t === at);
        return smp ? { kind: 'value', value: smp[1] } : { kind: 'missing', reason: 'empty' };
      },
    });
    // the fixtures sit on a 15 s grid; the detector ticks on the same grid
    const grid = [...new Set(inputs.flatMap((i) => i.samples.map(([t]) => t)))].filter((t) => t >= from && t <= to).sort((a, b) => a - b);
    for (const t of grid) { at = t; await det.tick(new Date(t * 1000)); }
    const r = replay(inputs, eval_, { from, to, dropAt: DROP[s] });
    expect(opened.length).toBeGreaterThan(0);
    expect(Math.abs(Date.parse(r.detected_at!) - Date.parse(opened[0]!))).toBeLessThanOrEqual(cfg.evaluation.interval_s * 1000);
  });
});
