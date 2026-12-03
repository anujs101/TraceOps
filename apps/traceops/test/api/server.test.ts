import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Evidence, Incident, LlmCall } from '@traceops/contracts';
import { MemoryStore } from '../../src/api/memory-store.ts';
import { startApi } from '../../src/api/server.ts';
import { INV_FAILED, INV_RUNNING, INV_UNVALIDATED, INV_VALIDATED, seedS1 } from '../../src/api/dev/seed-s1.ts';
import { FOLLOWUP_AGREES, FOLLOWUP_REVISED, seedFollowup } from '../../src/api/dev/seed-followup.ts';
import { S1_INCIDENT } from '../investigator/fakes.ts';

let server: Server;
let base: string;
const store = new MemoryStore();

beforeAll(async () => {
  await seedS1(store);
  server = await startApi(store, { port: 0 });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

const get = async (p: string, init?: RequestInit) => { const r = await fetch(base + p, init); return { status: r.status, body: await r.json() as any, headers: r.headers }; };
const post = (p: string) => get(p, { method: 'POST' });

describe('seed (real investigate() over S1 fixtures)', () => {
  it('produces a validated report, an unvalidated one, a failed and a running investigation', async () => {
    const validated = await store.getReport(INV_VALIDATED);
    expect(validated?.violations).toEqual([]);
    expect(validated).toMatchObject({ validation: 'passed', repair_attempted: false });
    expect(await store.getReport(INV_UNVALIDATED)).toMatchObject({ validation: 'failed', repair_attempted: true });
    expect((await store.getReport(INV_UNVALIDATED))!.violations.map((v) => v.rule)).toEqual(expect.arrayContaining(['V3', 'V5']));
    expect(await store.getInvestigation(INV_UNVALIDATED)).toMatchObject({ status: 'completed' });
    expect(await store.getInvestigation(INV_FAILED)).toMatchObject({ status: 'failed', tool_calls: 0 });
    expect(await store.getReport(INV_FAILED)).toBeNull();
    expect(await store.getInvestigation(INV_RUNNING)).toMatchObject({ status: 'running' });
  });
});

describe('GET endpoints', () => {
  it('health', async () => { expect(await get('/api/health')).toMatchObject({ status: 200, body: { status: 'ok' } }); });

  it('lists incidents (contract-shaped)', async () => {
    const r = await get('/api/incidents');
    expect(r.status).toBe(200);
    expect(r.body).toHaveLength(1);
    expect(() => Incident.parse(r.body[0])).not.toThrow();
    expect(r.headers.get('content-type')).toMatch(/application\/json/);
  });

  it('gets one incident and its investigations, newest first', async () => {
    expect((await get(`/api/incidents/${S1_INCIDENT.id}`)).body.id).toBe(S1_INCIDENT.id);
    const r = await get(`/api/incidents/${S1_INCIDENT.id}/investigations`);
    expect(r.body.map((i: any) => i.id)).toHaveLength(4);
    expect(r.body[0].id).toBe(INV_RUNNING);
  });

  it('evidence rows are contract Evidence, in order', async () => {
    const r = await get(`/api/investigations/${INV_VALIDATED}/evidence`);
    expect(r.body.map((e: any) => e.id)).toEqual(['ev_1', 'ev_2', 'ev_3', 'ev_4', 'ev_5', 'ev_6', 'ev_7', 'ev_8']);
    for (const e of r.body) expect(() => Evidence.parse(e)).not.toThrow();
    expect(r.body[0].rendered_query).toContain('histogram_quantile');
  });

  it('report and llm_calls', async () => {
    const rep = await get(`/api/investigations/${INV_VALIDATED}/report`);
    expect(rep.body).toMatchObject({ investigation_id: INV_VALIDATED, validation: 'passed' });
    const calls = await get(`/api/investigations/${INV_VALIDATED}/llm-calls`);
    for (const c of calls.body) expect(() => LlmCall.parse(c)).not.toThrow();
    expect(calls.body.map((c: any) => c.turn)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(calls.body.at(-1)).toMatchObject({ stage: 'report', kind: 'structured' });
  });

  it('report is 404 until one exists', async () => {
    expect((await get(`/api/investigations/${INV_RUNNING}/report`)).status).toBe(404);
  });

  it('404 for unknown ids and paths; 405 for wrong method', async () => {
    expect((await get('/api/incidents/nope')).status).toBe(404);
    expect((await get('/api/incidents/nope/investigations')).status).toBe(404);
    expect((await get('/api/investigations/nope/evidence')).status).toBe(404);
    expect((await get('/api/investigations/nope/llm-calls')).status).toBe(404);
    expect((await get('/api/whatever')).status).toBe(404);
    expect((await get('/api/incidents', { method: 'POST' })).status).toBe(405);
    expect((await get(`/api/investigations/${INV_RUNNING}/cancel`)).status).toBe(405);
  });
});

describe('GET /api/incidents/summary (v1.7)', () => {
  it('is its own route, not swallowed by /incidents/:id', async () => {
    const r = await get('/api/incidents/summary');
    expect(r.status).toBe(200);
    expect(Array.isArray(r.body)).toBe(true);
    expect(r.body).toHaveLength(1);
    expect(r.body[0]).toMatchObject({ incident: { id: S1_INCIDENT.id }, investigation_count: 4, latest: { id: INV_RUNNING } });
    expect((await get('/api/incidents/summary', { method: 'POST' })).status).toBe(405);
  });

  it('latest_report is null while the latest investigation runs', async () => {
    expect((await get('/api/incidents/summary')).body[0].latest_report).toBeNull();
  });

  it('carries validation and top hypothesis once the latest investigation has a report', async () => {
    const s = new MemoryStore();
    await seedS1(s);
    s.putInvestigation({ ...(await s.getInvestigation(INV_RUNNING))!, status: 'completed', finished_at: '2026-01-01T00:00:00.000Z' });
    s.reports.set(INV_RUNNING, (await s.getReport(INV_VALIDATED))!);
    const [row] = await s.listIncidentSummaries();
    expect(row!.latest_report).toMatchObject({ validation: 'passed', repair_attempted: false });
    expect(row!.latest_report!.top_hypothesis).toMatchObject({ id: 'hyp_1' });
  });

  it('a malformed stored report gives top_hypothesis null, never an error', async () => {
    const s = new MemoryStore();
    await seedS1(s);
    s.putInvestigation({ ...(await s.getInvestigation(INV_RUNNING))!, status: 'completed', finished_at: '2026-01-01T00:00:00.000Z' });
    s.reports.set(INV_RUNNING, { ...(await s.getReport(INV_VALIDATED))!, investigation_id: INV_RUNNING, report: { nonsense: true } });
    const srv = await startApi(s, { port: 0 });
    try {
      const r = await fetch(`http://127.0.0.1:${(srv.address() as AddressInfo).port}/api/incidents/summary`);
      expect(r.status).toBe(200);
      const body = await r.json() as any;
      expect(body[0].latest_report).toMatchObject({ validation: 'passed', top_hypothesis: null });
    } finally { await new Promise<void>((x) => srv.close(() => x())); }
  });
});

describe('v1.8 seam: listInvestigations newest first', () => {
  it('orders by started_at DESC, then id DESC on a tie (same order as the Pg store)', async () => {
    const s = new MemoryStore();
    const row = (id: string, started_at: string) => ({ id, incident_id: S1_INCIDENT.id, job_id: null, status: 'completed' as const, trigger: 'auto' as const,
      follows_investigation_id: null, model: 'm', started_at, finished_at: null, tool_calls: 0, cancel_requested: false, error: null });
    s.putInvestigation(row('00000000-0000-4000-8000-00000000000a', '2026-12-03T10:00:00.000Z'));
    s.putInvestigation(row('00000000-0000-4000-8000-00000000000c', '2026-12-03T10:00:00.000Z'));
    s.putInvestigation(row('00000000-0000-4000-8000-00000000000b', '2026-12-03T10:05:00.000Z'));
    expect((await s.listInvestigations(S1_INCIDENT.id)).map((r) => r.id.slice(-1))).toEqual(['b', 'c', 'a']);
  });
});

describe('POST endpoints', () => {
  it('rerun enqueues a manual job with the contract idempotency key', async () => {
    const r = await post(`/api/incidents/${S1_INCIDENT.id}/rerun`);
    expect(r.status).toBe(202);
    const job = store.jobs.at(-1)!;
    expect(r.body.job_id).toBe(job.id);
    expect(job.idempotency_key).toMatch(new RegExp(`^incident:${S1_INCIDENT.id}:manual:[0-9a-f-]{36}$`));
    expect((await post('/api/incidents/nope/rerun')).status).toBe(404);
  });

  it('cancel sets cancel_requested on a running investigation; 409 otherwise', async () => {
    expect(await post(`/api/investigations/${INV_VALIDATED}/cancel`)).toMatchObject({ status: 409, body: { error: 'not_running' } });
    expect((await post(`/api/investigations/${INV_RUNNING}/cancel`)).status).toBe(202);
    expect((await store.getInvestigation(INV_RUNNING))!.cancel_requested).toBe(true);
    expect((await post('/api/investigations/nope/cancel')).status).toBe(404);
  });
});

describe('hardening', () => {
  it('CORS only for the UI origin', async () => {
    expect((await get('/api/health', { headers: { origin: 'http://localhost:5173' } })).headers.get('access-control-allow-origin')).toBe('http://localhost:5173');
    expect((await get('/api/health', { headers: { origin: 'http://evil.example' } })).headers.get('access-control-allow-origin')).toBeNull();
  });

  it('store errors become a generic 500 without details', async () => {
    const broken = new MemoryStore();
    broken.listIncidents = async () => { throw new Error('connection string postgres://user:secret@db'); };
    const s = await startApi(broken, { port: 0 });
    try {
      const r = await fetch(`http://127.0.0.1:${(s.address() as AddressInfo).port}/api/incidents`);
      expect(r.status).toBe(500);
      const text = await r.text();
      expect(text).toBe('{"error":"internal"}');
    } finally { await new Promise<void>((r) => s.close(() => r())); }
  });
});

describe('phase 2 follow-up seed (real investigate() over S1 fixtures)', () => {
  it('stores the follow-up trigger and the link to the initial investigation, newest first', async () => {
    const s = new MemoryStore();
    await seedFollowup(s);
    const invs = await s.listInvestigations(FOLLOWUP_REVISED.incident);
    expect(invs.map((r) => [r.id, r.trigger, r.follows_investigation_id])).toEqual([
      [FOLLOWUP_REVISED.followup, 'followup', FOLLOWUP_REVISED.initial],
      [FOLLOWUP_REVISED.initial, 'auto', null],
    ]);
  });

  it('revised pair: failed db_pool_exhaustion then validated cpu_saturation; the list summary reports report_parsed true', async () => {
    const s = new MemoryStore();
    await seedFollowup(s);
    expect((await s.getReport(FOLLOWUP_REVISED.initial))!.validation).toBe('failed');
    expect((await s.getReport(FOLLOWUP_REVISED.followup))!.validation).toBe('passed');
    const row = (await s.listIncidentSummaries()).find((x) => x.incident.id === FOLLOWUP_REVISED.incident)!;
    expect(row.investigation_count).toBe(2);
    expect(row.latest_report).toMatchObject({ validation: 'passed', report_parsed: true });
    expect(row.latest_report!.top_hypothesis).toMatchObject({ category: 'cpu_saturation' });
  });

  it('agreeing pair: the follow-up has the same top category as the initial report', async () => {
    const s = new MemoryStore();
    await seedFollowup(s);
    const row = (await s.listIncidentSummaries()).find((x) => x.incident.id === FOLLOWUP_AGREES.incident)!;
    expect(row.latest_report!.top_hypothesis).toMatchObject({ category: 'db_pool_exhaustion' });
    expect((await s.getReport(FOLLOWUP_AGREES.initial))!.validation).toBe('failed');
  });

  it('report_parsed is false for a report that does not parse and true for one that does', async () => {
    const s = new MemoryStore();
    await seedFollowup(s);
    s.reports.set(FOLLOWUP_REVISED.followup, { ...(await s.getReport(FOLLOWUP_REVISED.followup))!, report: { nonsense: true } });
    const row = (await s.listIncidentSummaries()).find((x) => x.incident.id === FOLLOWUP_REVISED.incident)!;
    expect(row.latest_report).toMatchObject({ report_parsed: false, top_hypothesis: null });
  });
});
