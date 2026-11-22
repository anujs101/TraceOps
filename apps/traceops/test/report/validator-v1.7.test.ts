/**
 * Contracts v1.7 validator changes, checked against stored live runs (read-only).
 * docs/proposals/validator-timeline-placeholders.md, quantities-trailing-punctuation.md, report-summary-length.md
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { Evidence } from '@traceops/contracts';
import { validateReport } from '../../src/report/validator.ts';

const RUNS = fileURLToPath(new URL('../../../../docs/runs/', import.meta.url));
const load = (run: string) => ({
  report: JSON.parse(readFileSync(`${RUNS}${run}/report.json`, 'utf8')).report as Record<string, any>,
  evidence: JSON.parse(readFileSync(`${RUNS}${run}/evidence.json`, 'utf8')) as Evidence[],
});

describe('v1.7 V3: timeline placeholders must be bound by an observation value', () => {
  it('s1-20261119T104115Z (stored as passed under v1.6) now fails V3 twice, on the two unbound timeline keys', () => {
    const { report, evidence } = load('s1-20261119T104115Z');
    const res = validateReport(report, evidence);
    expect(res.passed).toBe(false);
    expect(res.violations).toEqual([
      { rule: 'V3', path: 'timeline.1.event', message: 'placeholder {pool_used_early} has no value' },
      { rule: 'V3', path: 'timeline.2.event', message: 'placeholder {pool_used_mid} has no value' },
    ]);
  });

  it('a timeline placeholder bound by any observation passes', () => {
    const { report, evidence } = load('s1-20261119T104115Z');
    const key = report.observations[0].values[0].key as string;
    const fixed = structuredClone(report);
    fixed.timeline[1].event = `pool in use reached {${key}}`;
    fixed.timeline[2].event = `pool in use reached {${key}} again`;
    expect(validateReport(fixed, evidence).violations).toEqual([]);
  });
});

describe('v1.7 quantities: "(version 1.0.1)." is not a bare number', () => {
  it('s2-20261119T183517Z no longer reports "1.0.1)" at timeline.2', () => {
    const { report, evidence } = load('s2-20261119T183517Z');
    const msgs = validateReport(report, evidence).violations.map((v) => `${v.path} ${v.message}`);
    expect(msgs.some((m) => m.includes('1.0.1'))).toBe(false);
  });
});

describe('v1.7 V0: the summary message gives the measured length', () => {
  it('s2-20261119T205146Z: 605 chars', () => {
    const { report, evidence } = load('s2-20261119T205146Z');
    expect(validateReport(report, evidence).violations).toEqual([
      { rule: 'V0', path: 'summary', message: 'summary is 605 chars; must be <= 600 (cut at least 5)' },
    ]);
  });
});
