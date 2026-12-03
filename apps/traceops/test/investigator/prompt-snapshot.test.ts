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
