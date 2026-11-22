/**
 * Loads a recorded live run (docs/runs/<run>/: summary, evidence, report,
 * llm_calls) into a MemoryStore, as the worker would have written it. Real
 * data only: the only additions are the row fields a run summary does not
 * record (job_id, cancel_requested, resolved_at when absent).
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Incident } from '@traceops/contracts';
import type { MemoryStore } from '../../traceops/src/api/memory-store.ts';

export const RUNS_DIR = resolve(import.meta.dirname, '../../../docs/runs');

const read = (dir: string, f: string) => JSON.parse(readFileSync(join(dir, f), 'utf8'));
const FILES = ['summary.json', 'evidence.json', 'report.json', 'llm_calls.json'];

export function runDirs(): string[] {
  if (!existsSync(RUNS_DIR)) return [];
  return readdirSync(RUNS_DIR).sort().map((d) => join(RUNS_DIR, d)).filter((d) => FILES.every((f) => existsSync(join(d, f))));
}

/**
 * What the UI reads of a run summary. Older recorded runs lack `incident.service`, `fingerprint`,
 * `first_started_at` and `investigation.model`; those get display defaults, everything else is validated
 * (the incident fields against the contract schema).
 */
const INCIDENT_KEYS = ['id', 'group', 'status', 'severity', 'started_at', 'detected_at', 'reopen_count', 'trigger'] as const;
const RunIncident = Incident.pick(Object.fromEntries(INCIDENT_KEYS.map((k) => [k, true])) as { [K in (typeof INCIDENT_KEYS)[number]]: true });
const STATUSES = ['running', 'completed', 'failed', 'cancelled'];

export function parseRunSummary(summary: unknown): { incident: Record<string, any>; investigation: Record<string, any> } {
  const obj = (v: unknown, what: string): Record<string, any> => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error(`${what}: not an object`);
    return v as Record<string, any>;
  };
  const root = obj(summary, 'summary');
  const incident = obj(root.incident, 'incident');
  const investigation = obj(root.investigation, 'investigation');
  RunIncident.parse(Object.fromEntries(INCIDENT_KEYS.map((k) => [k, incident[k]])));
  if (typeof investigation.id !== 'string' || typeof investigation.started_at !== 'string' || typeof investigation.tool_calls !== 'number' || !STATUSES.includes(investigation.status)) {
    throw new Error('investigation: id, status, started_at and tool_calls are required');
  }
  if (incident.service !== undefined && typeof incident.service !== 'string') throw new Error('incident.service: not a string');
  if (investigation.model !== undefined && typeof investigation.model !== 'string') throw new Error('investigation.model: not a string');
  return {
    incident: { resolved_at: null, first_started_at: incident.started_at, ...incident, service: incident.service ?? 'unknown' },
    investigation: { job_id: null, cancel_requested: false, finished_at: null, error: null, trigger: 'auto', ...investigation, model: investigation.model ?? 'unknown' },
  };
}

/** Returns null (and says why on stderr) for a run whose summary does not validate, so one bad run never stops the dev API. */
export function loadRun(store: MemoryStore, dir: string): { incidentId: string; investigationId: string } | null {
  let parsed: ReturnType<typeof parseRunSummary>;
  try { parsed = parseRunSummary(read(dir, 'summary.json')); } catch (e) {
    console.error(`skipped ${dir.split('/').pop()}: summary.json does not validate (${e instanceof Error ? e.message.split('\n')[0] : 'unreadable'})`);
    return null;
  }
  const { incident: inc, investigation: inv } = parsed;
  store.addIncident(inc as never);
  store.putInvestigation({ ...inv, incident_id: inc.id } as never);
  store.evidence.set(inv.id, read(dir, 'evidence.json'));
  // runs recorded before v1.7 have no attempts; the store reads those back as [] (migration 002 default)
  store.reports.set(inv.id, { attempts: [], ...read(dir, 'report.json') });
  for (const c of read(dir, 'llm_calls.json')) store.addLlmCall(c);
  return { incidentId: inc.id, investigationId: inv.id };
}
