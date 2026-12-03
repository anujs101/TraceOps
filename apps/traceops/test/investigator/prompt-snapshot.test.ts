/**
 * Spec J §5: the prompt for an OPEN incident must stay byte-identical. The snapshots in
 * __snapshots__/prompt-snapshot.test.ts.snap were written on main (6f03c14) before any v1.8 prompt
 * change. Never update them to make a change pass: a diff here means the initial prompt changed.
 */
import { describe, expect, it } from 'vitest';
import { buildReportSystemPrompt, buildReportUserMessage, buildSystemPrompt, buildUserMessage } from '../../src/investigator/prompt.ts';
import { INVESTIGATION_START, S1_INCIDENT } from './fakes.ts';

describe('initial (open-incident) prompt is byte-identical to main', () => {
  it('the fixture incident is open', () => { expect(S1_INCIDENT.resolved_at).toBeNull(); });
  it('buildSystemPrompt', () => { expect(buildSystemPrompt(S1_INCIDENT, INVESTIGATION_START)).toMatchSnapshot(); });
  it('buildUserMessage', () => { expect(buildUserMessage(S1_INCIDENT)).toMatchSnapshot(); });
  it('buildReportSystemPrompt', () => { expect(buildReportSystemPrompt(S1_INCIDENT, INVESTIGATION_START)).toMatchSnapshot(); });
  it('buildReportUserMessage (no evidence, no notes)', () => { expect(buildReportUserMessage(S1_INCIDENT, [], null)).toMatchSnapshot(); });
});

describe('follow-up (resolved incident) prompt: the one v1.8 line (spec J §5.4)', () => {
  const RESOLVED_AT = '2026-11-16T18:40:00.000Z';
  const resolved = { ...S1_INCIDENT, status: 'resolved' as const, resolved_at: RESOLVED_AT };
  const OPEN_BASELINE = '(same length, immediately before)';
  const RESOLVED_BASELINE = '(immediately before; anchored to detection, so shorter than the incident window)';
  const count = (s: string, sub: string) => s.split(sub).length - 1;

  it('the user message carries "Resolved at <resolved_at>." exactly once, right after the started/detected line', () => {
    const msg = buildUserMessage(resolved);
    expect(count(msg, `Resolved at ${RESOLVED_AT}.`)).toBe(1);
    const lines = msg.split('\n');
    expect(lines[lines.findIndex((l) => l.startsWith('Started at ')) + 1]).toBe(`Resolved at ${RESOLVED_AT}.`);
  });
  it('otherwise the user message is the open one plus that line only', () => {
    expect(buildUserMessage(resolved).replace(`\nResolved at ${RESOLVED_AT}.`, '')).toBe(buildUserMessage({ ...S1_INCIDENT, status: 'resolved' }));
  });
  it('the report user message inherits the line once', () => {
    expect(count(buildReportUserMessage(resolved, [], null), 'Resolved at ')).toBe(1);
  });
  it('the baseline wording is corrected only when resolved', () => {
    const sys = buildSystemPrompt(resolved, INVESTIGATION_START);
    expect(sys).toContain(RESOLVED_BASELINE);
    expect(sys).not.toContain(OPEN_BASELINE);
    expect(sys.replace(RESOLVED_BASELINE, OPEN_BASELINE)).toBe(buildSystemPrompt({ ...S1_INCIDENT, status: 'resolved' }, INVESTIGATION_START));
    expect(buildSystemPrompt(S1_INCIDENT, INVESTIGATION_START)).toContain(OPEN_BASELINE);
    expect(buildSystemPrompt(S1_INCIDENT, INVESTIGATION_START)).not.toContain(RESOLVED_BASELINE);
  });
});
