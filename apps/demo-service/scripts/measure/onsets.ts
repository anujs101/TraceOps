/**
 * Pure analysis for spec M: onsets, leads, sample spacing and a detector replay. No I/O here;
 * onsets-cli.ts fetches. Times are unix seconds (as Prometheus returns them).
 */
import { toIsoUtcMs } from '@traceops/contracts';
import { breaches, OK, step, type RulePhase } from '../../../traceops/src/detector/state-machine.ts';

export type Sample = [t: number, v: number];

/** Prometheus `matrix` response (or its parsed `data`) → samples of the first series; NaN / non-numeric dropped. */
export function toSamples(body: unknown): Sample[] {
  const b = body as { data?: { result?: Array<{ values?: Array<[number, string]> }> } };
  const values = b?.data?.result?.[0]?.values ?? [];
  return values.map(([t, v]): Sample => [Number(t), Number(v)]).filter(([, v]) => Number.isFinite(v));
}

export type OnsetRule = { kind: 'sigma'; k: number } | { kind: 'floor'; floor: number };
export type OnsetResult = {
  t: number | null; // first qualifying sample time at/after the deploy
  value: number | null;
  threshold: number; // what was crossed
  rule: OnsetRule; // recorded with the output
  baseline: { n: number; mean: number; sd: number } | null; // null for floor rules
};

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const sd = (xs: number[]) => {
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length); // population σ of the healthy period
};

/** First sample at/after `deployAt` above baseline mean + k·σ (baseline = samples before the deploy), or ≥ the fixed floor. */
export function onset(samples: Sample[], deployAt: number, rule: OnsetRule): OnsetResult {
  let threshold: number;
  let baseline: OnsetResult['baseline'] = null;
  if (rule.kind === 'floor') threshold = rule.floor;
  else {
    const base = samples.filter(([t]) => t < deployAt).map(([, v]) => v);
    if (base.length === 0) throw new Error('onset: no baseline samples before the deploy');
    baseline = { n: base.length, mean: mean(base), sd: sd(base) };
    threshold = baseline.mean + rule.k * baseline.sd;
  }
  const hit = samples.find(([t, v]) => t >= deployAt && (rule.kind === 'floor' ? v >= threshold : v > threshold));
  return { t: hit?.[0] ?? null, value: hit?.[1] ?? null, threshold, rule, baseline };
}

/** lead_s > 0 means ELU crossed first. `elu_minus_other_s` is the spec's literal "ELU onset − X onset" (negative = ELU first). */
export function leads(elu: { t: number | null }, other: { t: number | null }, intervalS: number) {
  if (elu.t === null || other.t === null) return { lead_s: null, lead_intervals: null, elu_minus_other_s: null };
  const d = other.t - elu.t;
  return { lead_s: d, lead_intervals: d / intervalS, elu_minus_other_s: -d };
}

const nearestRank = (sorted: number[], p: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))]!;

/** Gaps between consecutive raw sample times whose both ends lie in [from, to]. */
export function spacing(rawTimes: number[], w: { from: number; to: number }) {
  const ts = rawTimes.filter((t) => t >= w.from && t <= w.to).sort((a, b) => a - b);
  const gaps = ts.slice(1).map((t, i) => t - ts[i]!);
  if (gaps.length === 0) return { n_gaps: 0, median_s: null, p95_s: null, max_s: null };
  const s = [...gaps].sort((a, b) => a - b);
  return { n_gaps: gaps.length, median_s: nearestRank(s, 0.5), p95_s: nearestRank(s, 0.95), max_s: s[s.length - 1]! };
}

export type ReplayRule = { id: string; op: '>' | '<'; threshold: number; samples: Sample[] };
export type ReplayResult = {
  detected_at: string | null; // first evaluation that reaches `firing`
  resolved_at: string | 'not resolved'; // first evaluation after which every rule is ok (the Detector's allOk rule)
  drop_to_resolved_s: number | null;
};

/**
 * Re-runs the detector's state machine (step()) over evaluations at the sample times in [from, to].
 * Same semantics as Detector.tick: a missing sample is no observation; the incident resolves on the tick
 * where a rule goes to_ok and every rule of the group is ok. First episode only.
 */
export function replay(
  rules: ReplayRule[],
  evaluation: { fire_after: number; resolve_after: number },
  w: { from: number; to: number; dropAt: number },
): ReplayResult {
  const ticks = [...new Set(rules.flatMap((r) => r.samples.map(([t]) => t)))].filter((t) => t >= w.from && t <= w.to).sort((a, b) => a - b);
  const byRule = new Map(rules.map((r) => [r.id, new Map(r.samples)]));
  const phase = new Map<string, RulePhase>(rules.map((r) => [r.id, OK]));
  let detected: number | null = null;
  for (const t of ticks) {
    const at = toIsoUtcMs(new Date(t * 1000));
    let toOk = false;
    for (const r of rules) {
      const v = byRule.get(r.id)!.get(t);
      const obs = v === undefined || !Number.isFinite(v) ? 'missing' : breaches(r.op, v, r.threshold) ? 'breach' : 'ok';
      const { state, transition } = step(phase.get(r.id)!, obs, evaluation, at);
      phase.set(r.id, state);
      if (transition === 'to_firing' && detected === null) detected = t;
      if (transition === 'to_ok') toOk = true;
    }
    if (detected !== null && toOk && [...phase.values()].every((p) => p.phase === 'ok')) {
      return { detected_at: toIsoUtcMs(new Date(detected * 1000)), resolved_at: toIsoUtcMs(new Date(t * 1000)), drop_to_resolved_s: t - w.dropAt };
    }
  }
  return { detected_at: detected === null ? null : toIsoUtcMs(new Date(detected * 1000)), resolved_at: 'not resolved', drop_to_resolved_s: null };
}
