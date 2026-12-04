/**
 * Fetch + analyse one measurement run (spec M §5.3). Telemetry only.
 * Usage: tsx scripts/measure/onsets-cli.ts <runner-summary.json> <interval_s> [--out <dir>] [--prom <url>]
 * The run window (tBaselineStart / tDeploy / tDrop / tEnd) comes from the runner's summary file.
 * Writes <out>/series.json (raw) and <out>/analysis.json (onsets, leads, spacing, replay); prints analysis.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { METRICS, renderPromql, SERVICE, type MetricName } from '@traceops/contracts';
import { loadRuleConfig } from '../../../traceops/src/detector/config.ts';
import { leads, onset, replay, spacing, toSamples, type OnsetResult, type OnsetRule, type Sample } from './onsets';

const args = process.argv.slice(2);
const flag = (n: string) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const [summaryPath, intervalArg] = args;
if (!summaryPath || !intervalArg || !/^\d+$/.test(intervalArg) || Number(intervalArg) < 1) {
  throw new Error('usage: onsets-cli.ts <runner-summary.json> <interval_s> [--out <dir>] [--prom <url>]');
}
const intervalS = Number(intervalArg);
const PROM = flag('--prom') ?? process.env.PROMETHEUS_URL ?? 'http://localhost:9090';
const OUT = flag('--out') ?? path.dirname(path.resolve(summaryPath));

const run = JSON.parse(readFileSync(summaryPath, 'utf8')) as { scenario: string; times: Record<'tBaselineStart' | 'tDeploy' | 'tDrop' | 'tEnd', string> & { tDropEnd?: string } };
const sec = (k: 'tBaselineStart' | 'tDeploy' | 'tDrop' | 'tEnd' | 'tDropEnd') => Date.parse(run.times[k]!) / 1000;
// v1.8 runner (spec J §5.6) rolls back to FAULT=none after tDropEnd: the fault window, and so the replay, ends there.
// Pre-v1.8 summaries (spec M's matrix) have no tDropEnd and end at tEnd, as before.
const [t0, tDeploy, tDrop] = [sec('tBaselineStart'), sec('tDeploy'), sec('tDrop')];
const tEnd = run.times.tDropEnd ? sec('tDropEnd') : sec('tEnd');
const tTail = tEnd + 15;

async function get(pathAndQuery: string): Promise<any> {
  const res = await fetch(`${PROM}${pathAndQuery}`);
  const body: any = await res.json();
  if (!res.ok || body.status !== 'success') throw new Error(`prometheus ${res.status}: ${String(body.error).slice(0, 200)} for ${pathAndQuery.slice(0, 120)}`);
  return body;
}
const range = (query: string, start: number, end: number, step: number) =>
  get(`/api/v1/query_range?${new URLSearchParams({ query, start: String(start), end: String(end), step: String(step) })}`);
const tpl = (m: MetricName) => renderPromql(m, SERVICE);
/** The same template with its rate window narrowed: derived from the contract string, not retyped. */
const rate10s = (m: MetricName) => {
  const q = tpl(m);
  if (!q.includes('[1m]')) throw new Error(`rate10s: template for ${m} has no [1m] window to narrow: ${q}`);
  return q.replaceAll('[1m]', '[10s]');
};

const GAUGES: Array<{ key: string; metric: MetricName; rule: OnsetRule }> = [
  { key: 'eventloop_utilization', metric: 'eventloop_utilization', rule: { kind: 'sigma', k: 3 } },
  { key: 'pool_used', metric: 'pool_used', rule: { kind: 'floor', floor: 5 } },
  { key: 'pool_pending', metric: 'pool_pending', rule: { kind: 'floor', floor: 1 } },
  { key: 'eventloop_delay_p99', metric: 'eventloop_delay_p99', rule: { kind: 'sigma', k: 3 } },
];
const QUANTILES: MetricName[] = ['latency_p95', 'pool_wait_p95', 'db_operation_p95'];

async function main() {
  const raw: Record<string, unknown> = {};
  const samples: Record<string, Sample[]> = {};
  const queries: Record<string, string> = {};
  const add = async (key: string, query: string, step: number, from = t0, to = tTail) => {
    queries[key] = query;
    const body = await range(query, from, to, step);
    raw[key] = body.data;
    samples[key] = toSamples(body);
  };
  for (const g of GAUGES) await add(g.key, tpl(g.metric), intervalS);
  for (const q of QUANTILES) {
    await add(`${q}@rate1m`, tpl(q), intervalS);
    await add(`${q}@rate10s`, rate10s(q), intervalS);
  }

  // raw ELU sample timestamps: range selector on the metric itself (query_range would return a regular grid)
  const span = Math.ceil(tTail - t0) + 60;
  const rawQuery = `${METRICS.eventLoopUtilization}{service_name="${SERVICE}"}[${span}s]`;
  const rawBody = await get(`/api/v1/query?${new URLSearchParams({ query: rawQuery, time: String(tTail) })}`);
  const rawTimes: number[] = (rawBody.data.result as Array<{ values: Array<[number, string]> }>).flatMap((s) => s.values.map(([t]) => Number(t)));
  raw['eventloop_utilization_raw'] = rawBody.data;
  queries['eventloop_utilization_raw'] = rawQuery;

  // onsets
  const onsets: Record<string, OnsetResult | { error: string }> = {};
  const tryOnset = (key: string, rule: OnsetRule) => {
    try { onsets[key] = onset(samples[key] ?? [], tDeploy, rule); } catch (e) { onsets[key] = { error: e instanceof Error ? e.message : String(e) }; }
  };
  for (const g of GAUGES) tryOnset(g.key, g.rule);
  for (const q of QUANTILES) for (const w of ['rate1m', 'rate10s']) tryOnset(`${q}@${w}`, { kind: 'sigma', k: 3 });
  const asT = (k: string) => { const o = onsets[k]; return o && 'threshold' in o ? o : { t: null }; };
  const elu = asT('eventloop_utilization');
  const lead = {
    elu_vs_pool_used: leads(elu, asT('pool_used'), intervalS),
    elu_vs_pool_pending: leads(elu, asT('pool_pending'), intervalS),
  };

  // spacing of the raw ELU samples: healthy baseline vs saturation (ELU onset → drop)
  const sample_spacing = {
    baseline: spacing(rawTimes, { from: t0, to: tDeploy }),
    saturation: elu.t === null ? null : spacing(rawTimes, { from: elu.t, to: tDrop }),
  };

  // detector replay: the two rule templates at the evaluation interval (a range query at step 15 s evaluates the
  // template at the same instants an instant query per tick would), deploy → end of run
  const cfg = loadRuleConfig();
  const rules = [];
  for (const r of cfg.rules) {
    const q = tpl(r.query);
    queries[`rule:${r.id}`] = q;
    const body = await range(q, tDeploy, tEnd, cfg.evaluation.interval_s);
    raw[`rule:${r.id}`] = body.data;
    rules.push({ id: r.id, op: r.op, threshold: r.threshold, samples: toSamples(body) });
  }
  const rep = replay(rules, cfg.evaluation, { from: tDeploy, to: tEnd, dropAt: tDrop });

  const analysis = {
    scenario: run.scenario, interval_s: intervalS, times: run.times, onset_rules_note: 'sigma: first sample >= deploy above baseline mean + k·σ (baseline = samples before the deploy); floor: first sample >= floor',
    onsets, leads: lead, sample_spacing, replay: rep,
    sample_counts: Object.fromEntries(Object.entries(samples).map(([k, v]) => [k, v.length])),
  };
  mkdirSync(OUT, { recursive: true });
  writeFileSync(path.join(OUT, 'series.json'), JSON.stringify({ prometheus: PROM, queries, raw }, null, 1));
  writeFileSync(path.join(OUT, 'analysis.json'), JSON.stringify(analysis, null, 2));
  console.log(JSON.stringify(analysis, null, 2));
}
main().catch((e) => { console.error(e); process.exit(1); });
