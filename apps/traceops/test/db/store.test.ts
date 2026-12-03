import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import Groq from 'groq-sdk';
import { ISO_UTC_MS, Incident, LlmCall, ReportApi } from '@traceops/contracts';
import { migrate } from '../../src/db/migrate.ts';
import { PgInvestigationStore } from '../../src/db/store.ts';
import { MemoryRecorder, RecordingProvider, toLlmCallRow } from '../../src/llm/index.ts';
import { GroqProvider } from '../../src/llm/groq/adapter.ts';
import { FakeGroqClient, textResponse } from '../llm/fakes.ts';
import { evidence as fixtureEvidence, firstLiveReport, repairedReport } from '../fixtures/first-live-report.ts';
import { generateValidatedReport } from '../../src/report/generate.ts';
import { DB_URL, createTestDb, seedIncident, type TestDb } from './helpers.ts';

describe.skipIf(!DB_URL)('db: schema, store and llm_calls (real Postgres)', () => {
  let db: TestDb;
  let store: PgInvestigationStore;
  beforeAll(async () => { db = await createTestDb(); store = new PgInvestigationStore(db.pool); });
  afterAll(async () => { await db?.drop(); });

  const newInvestigation = async () => {
    const incidentId = await seedIncident(db.pool);
    return store.createInvestigation({ incidentId, jobId: null, trigger: 'manual', model: 'openai/gpt-oss-20b' });
  };

  it('migrations are idempotent', async () => {
    expect(await migrate(db.pool)).toEqual([]);
    const t = await db.pool.query(`SELECT table_name FROM information_schema.tables WHERE table_schema = $1`, [db.schema]);
    expect(t.rows.map((r) => r.table_name)).toEqual(expect.arrayContaining(
      ['incidents', 'investigation_jobs', 'investigations', 'evidence', 'reports', 'llm_calls', 'scenario_runs']));
  });

  describe('incidents', () => {
    it('a duplicate open incident for one fingerprint is impossible (partial unique index)', async () => {
      await seedIncident(db.pool, { service: 'svc-a', group: 'dup' });
      await expect(seedIncident(db.pool, { service: 'svc-a', group: 'dup' })).rejects.toMatchObject({ code: '23505' });
    });
    it('a resolved incident does not block a new open one, and concurrent opens produce exactly one', async () => {
      await seedIncident(db.pool, { service: 'svc-b', group: 'g', status: 'resolved' });
      const results = await Promise.allSettled(Array.from({ length: 8 }, () => seedIncident(db.pool, { service: 'svc-b', group: 'g' })));
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    });
    it('reads return valid Incident records with IsoUtcMs times', async () => {
      const id = await seedIncident(db.pool, { status: 'resolved' });
      const inc = await store.getIncident(id);
      expect(Incident.safeParse(inc).success).toBe(true);
      expect(inc).toMatchObject({ status: 'resolved', started_at: '2026-11-16T18:25:00.000Z', resolved_at: '2026-11-16T18:35:00.000Z', reopen_count: 0 });
      for (const t of [inc!.started_at, inc!.detected_at, inc!.resolved_at!]) expect(t).toMatch(ISO_UTC_MS);
      expect((await store.listIncidents()).some((i) => i.id === id)).toBe(true);
      expect(await store.getIncident(randomUUID())).toBeNull();
    });
  });

  describe('investigations, evidence, reports', () => {
    it('evidence round-trips, is ordered numerically and is bound to its investigation', async () => {
      const inv = await newInvestigation();
      const sink = store.evidenceSink(inv.id);
      const rows = [...fixtureEvidence.map((e) => ({ ...e, investigation_id: inv.id })),
        { ...fixtureEvidence[0]!, id: 'ev_10', investigation_id: inv.id }];
      for (const r of [rows[4]!, ...rows.slice(0, 4)]) await sink.append(r); // insertion order != id order
      const back = await store.listEvidence(inv.id);
      expect(back.map((e) => e.id)).toEqual(['ev_1', 'ev_2', 'ev_3', 'ev_4', 'ev_10']);
      expect(back[0]).toEqual(rows[0]);
      await expect(sink.append({ ...rows[0]!, id: 'ev_1' })).rejects.toMatchObject({ code: '23505' }); // append-only keys
      await expect(sink.append({ ...rows[0]!, id: 'ev_11', investigation_id: randomUUID() })).rejects.toThrow(/another investigation/);
    });

    it('a null window and null args survive a round trip', async () => {
      const inv = await newInvestigation();
      const e = { ...fixtureEvidence[0]!, id: 'ev_1', investigation_id: inv.id, args: null, window: null, status: 'error' as const, error: 'invalid_input: x', result: null, stats: {} };
      await store.evidenceSink(inv.id).append(e);
      expect((await store.listEvidence(inv.id))[0]).toEqual(e);
    });

    it('reports save, upsert and read back; completed needs a report row', async () => {
      const inv = await newInvestigation();
      await expect(store.finishInvestigation(inv.id, { status: 'completed', toolCalls: 4, error: null })).rejects.toThrow(/reports row/);
      const row = { investigation_id: inv.id, report: firstLiveReport, validation: 'failed' as const, violations: [], warnings: [], repair_attempted: true, attempts: [] };
      await store.reportSink(inv.id).save(row);
      await store.reportSink(inv.id).save({ ...row, validation: 'passed' });
      expect(await store.getReport(inv.id)).toEqual({ ...row, validation: 'passed' });
      await store.finishInvestigation(inv.id, { status: 'completed', toolCalls: 4, error: null });
      const done = await store.getInvestigation(inv.id);
      expect(done).toMatchObject({ status: 'completed', tool_calls: 4, error: null });
      expect(done!.finished_at).toMatch(ISO_UTC_MS);
      expect(await store.getReport(randomUUID())).toBeNull();
    });

    it('finishInvestigation only finishes a running row: a stale worker cannot overwrite failed(worker_lost)', async () => {
      const inv = await newInvestigation();
      // what a reclaimer's failRunningForJob does to the stale run's row
      await db.pool.query(`UPDATE investigations SET status = 'failed', error = 'worker_lost', finished_at = now() WHERE id = $1`, [inv.id]);
      await store.reportSink(inv.id).save({ investigation_id: inv.id, report: firstLiveReport, validation: 'passed', violations: [], warnings: [], repair_attempted: false, attempts: [] });
      await store.finishInvestigation(inv.id, { status: 'completed', toolCalls: 4, error: null });
      expect(await store.getInvestigation(inv.id)).toMatchObject({ status: 'failed', error: 'worker_lost' });
    });

    it('reports.attempts end to end: generateValidatedReport (repair round) → Pg reportSink.save → getReport', async () => {
      const inv = await newInvestigation();
      const client = new FakeGroqClient([textResponse(JSON.stringify(firstLiveReport)), textResponse(JSON.stringify(repairedReport))]);
      const provider = new RecordingProvider(new GroqProvider(client, { model: 'm', reasoningEffort: null }), new MemoryRecorder());
      const { row } = await generateValidatedReport(provider, [{ role: 'user', content: 'write the report' }], fixtureEvidence,
        { investigationId: inv.id, sink: store.reportSink(inv.id), maxOutputTokens: 100 });
      expect(row.attempts!.map((a) => [a.round, a.validation])).toEqual([[0, 'failed'], [1, 'passed']]);
      expect(row.attempts![0]!.violations.length).toBeGreaterThan(0);

      const got = await store.getReport(inv.id);
      expect(got!.attempts).toEqual(row.attempts); // exactly what the generator built, in round order
      expect(got).toMatchObject({ validation: 'passed', repair_attempted: true });
      const raw = (await db.pool.query('SELECT attempts FROM reports WHERE investigation_id = $1', [inv.id])).rows[0].attempts;
      for (const a of raw) expect(Object.keys(a).sort()).toEqual(['round', 'validation', 'violations', 'warnings']); // never report text
    });

    it('reports.attempts (v1.7): each round validator result is written, upserted and read back in round order', async () => {
      const inv = await newInvestigation();
      const v0 = { rule: 'V2', path: 'observations.0.values.0', message: 'value 31.5 not in ev_1' };
      const attempts = [
        { round: 0, validation: 'failed' as const, violations: [v0], warnings: [] },
        { round: 1, validation: 'passed' as const, violations: [], warnings: [{ rule: 'W1', path: 'summary', message: 'long' }] },
      ];
      const row = { investigation_id: inv.id, report: firstLiveReport, validation: 'passed' as const, violations: [], warnings: attempts[1]!.warnings, repair_attempted: true, attempts };
      await store.reportSink(inv.id).save(row);
      expect(await store.getReport(inv.id)).toEqual(row);
      const stored = (await db.pool.query('SELECT attempts FROM reports WHERE investigation_id = $1', [inv.id])).rows[0].attempts;
      expect(stored.map((a: any) => a.round)).toEqual([0, 1]);
      for (const a of stored) expect(Object.keys(a).sort()).toEqual(['round', 'validation', 'violations', 'warnings']); // never report text
      await store.reportSink(inv.id).save({ ...row, attempts: [attempts[0]!] }); // upsert replaces attempts too
      expect((await store.getReport(inv.id))!.attempts).toEqual([attempts[0]]);
    });

    it('requestCancel flips cancel_requested; listInvestigations is per incident', async () => {
      const inv = await newInvestigation();
      expect((await store.getInvestigation(inv.id))!.cancel_requested).toBe(false);
      await store.requestCancel(inv.id);
      expect((await store.getInvestigation(inv.id))!.cancel_requested).toBe(true);
      expect((await store.listInvestigations(inv.incident_id)).map((i) => i.id)).toEqual([inv.id]);
    });

    it('enqueueManual uses a fresh incident:<id>:manual:<uuid> key each time', async () => {
      const incidentId = await seedIncident(db.pool);
      const a = await store.enqueueManual(incidentId);
      const b = await store.enqueueManual(incidentId);
      expect(a).not.toBe(b);
      const r = await db.pool.query('SELECT idempotency_key, status FROM investigation_jobs WHERE incident_id = $1', [incidentId]);
      expect(r.rows).toHaveLength(2);
      for (const k of r.rows) expect(k).toMatchObject({ status: 'queued', idempotency_key: expect.stringMatching(new RegExp(`^incident:${incidentId}:manual:[0-9a-f-]{36}$`)) });
    });
    it('failRunningForJob closes only this job\'s running investigations as failed(worker_lost)', async () => {
      const incidentId = await seedIncident(db.pool);
      const jobA = await store.enqueueManual(incidentId);
      const jobB = await store.enqueueManual(incidentId);
      const stale = await store.createInvestigation({ incidentId, jobId: jobA, trigger: 'manual', model: 'm' });
      const done = await store.createInvestigation({ incidentId, jobId: jobA, trigger: 'manual', model: 'm' });
      await store.finishInvestigation(done.id, { status: 'cancelled', toolCalls: 0, error: null });
      const other = await store.createInvestigation({ incidentId, jobId: jobB, trigger: 'manual', model: 'm' });

      expect(await store.failRunningForJob(jobA)).toBe(1);
      expect(await store.getInvestigation(stale.id)).toMatchObject({ status: 'failed', error: 'worker_lost', finished_at: expect.stringMatching(ISO_UTC_MS) });
      expect(await store.getInvestigation(done.id)).toMatchObject({ status: 'cancelled', error: null });
      expect(await store.getInvestigation(other.id)).toMatchObject({ status: 'running' });
      expect(await store.failRunningForJob(jobA)).toBe(0); // idempotent: first attempt of a job is a no-op
    });
  });

  describe('v1.8: follow-up trigger, follows_investigation_id, newest-first investigations', () => {
    it('listInvestigations returns newest first (started_at DESC, id DESC)', async () => {
      const incidentId = await seedIncident(db.pool);
      const a = await store.createInvestigation({ incidentId, jobId: null, trigger: 'auto', model: 'm', startedAt: '2026-12-03T10:00:00.000Z' });
      const b = await store.createInvestigation({ incidentId, jobId: null, trigger: 'manual', model: 'm', startedAt: '2026-12-03T10:05:00.000Z' });
      expect((await store.listInvestigations(incidentId)).map((i) => i.id)).toEqual([b.id, a.id]);
      expect(a.follows_investigation_id).toBeNull();
    });
    it('migration 003: trigger accepts followup; follows_investigation_id round-trips and is allowed only on a follow-up', async () => {
      const incidentId = await seedIncident(db.pool);
      const first = await store.createInvestigation({ incidentId, jobId: null, trigger: 'auto', model: 'm', startedAt: '2026-12-03T10:00:00.000Z' });
      const fu = randomUUID();
      await db.pool.query(`INSERT INTO investigations (id, incident_id, status, "trigger", model, started_at, follows_investigation_id)
                           VALUES ($1, $2, 'running', 'followup', 'm', '2026-12-03T10:06:00.000Z', $3)`, [fu, incidentId, first.id]);
      expect(await store.getInvestigation(fu)).toMatchObject({ trigger: 'followup', follows_investigation_id: first.id });
      await expect(db.pool.query(`INSERT INTO investigations (id, incident_id, status, "trigger", model, started_at, follows_investigation_id)
                                  VALUES ($1, $2, 'running', 'manual', 'm', now(), $3)`, [randomUUID(), incidentId, first.id])).rejects.toThrow(/investigations_follows_only_followup/);
      await expect(db.pool.query(`INSERT INTO investigations (id, incident_id, status, "trigger", model, started_at)
                                  VALUES ($1, $2, 'running', 'other', 'm', now())`, [randomUUID(), incidentId])).rejects.toThrow(/investigations_trigger_check/);
    });
  });

  describe('v1.8: follow-up linkage (persistence.md §1)', () => {
    const EP = '2026-12-03T10:00:00.000Z'; // the current episode's incidents.started_at
    const inv = async (incidentId: string, trigger: 'auto' | 'manual', startedAt: string, status: 'running' | 'completed' | 'failed' | 'cancelled') => {
      const i = await store.createInvestigation({ incidentId, jobId: null, trigger, model: 'm', startedAt });
      if (status !== 'running') await db.pool.query('UPDATE investigations SET status = $2, finished_at = now() WHERE id = $1', [i.id, status]);
      return i.id;
    };

    it('createInvestigation writes trigger followup and follows_investigation_id', async () => {
      const incidentId = await seedIncident(db.pool, { startedAt: EP });
      const parent = await inv(incidentId, 'auto', '2026-12-03T10:01:00.000Z', 'completed');
      const fu = await store.createInvestigation({ incidentId, jobId: null, trigger: 'followup', model: 'm', followsInvestigationId: parent });
      expect(fu).toMatchObject({ trigger: 'followup', follows_investigation_id: parent });
      expect(await store.getInvestigation(fu.id)).toMatchObject({ trigger: 'followup', follows_investigation_id: parent });
      const unlinked = await store.createInvestigation({ incidentId, jobId: null, trigger: 'followup', model: 'm', followsInvestigationId: null });
      expect(unlinked.follows_investigation_id).toBeNull();
    });

    it('newestCompletedInEpisode = the newest completed investigation started at or after the episode start', async () => {
      const incidentId = await seedIncident(db.pool, { startedAt: EP });
      await inv(incidentId, 'auto', '2026-12-03T10:01:00.000Z', 'completed');
      const newer = await inv(incidentId, 'manual', '2026-12-03T10:03:00.000Z', 'completed');
      await inv(incidentId, 'manual', '2026-12-03T10:04:00.000Z', 'failed'); // newer but not completed
      await inv(incidentId, 'manual', '2026-12-03T10:05:00.000Z', 'cancelled');
      await inv(incidentId, 'manual', '2026-12-03T10:06:00.000Z', 'running');
      expect(await store.newestCompletedInEpisode(incidentId, EP)).toBe(newer);
    });

    it('newestCompletedInEpisode is null when the initial investigation failed or is still running', async () => {
      const incidentId = await seedIncident(db.pool, { startedAt: EP });
      expect(await store.newestCompletedInEpisode(incidentId, EP)).toBeNull();
      await inv(incidentId, 'auto', '2026-12-03T10:01:00.000Z', 'failed');
      await inv(incidentId, 'auto', '2026-12-03T10:02:00.000Z', 'running');
      expect(await store.newestCompletedInEpisode(incidentId, EP)).toBeNull();
    });

    it('newestCompletedInEpisode never picks an investigation of the previous episode, nor of another incident', async () => {
      const incidentId = await seedIncident(db.pool, { startedAt: EP });
      await inv(incidentId, 'auto', '2026-12-03T09:40:00.000Z', 'completed'); // previous episode (before the reopen)
      await inv(incidentId, 'auto', '2026-12-03T09:59:59.999Z', 'completed'); // 1 ms before this episode started
      const other = await seedIncident(db.pool, { startedAt: EP });
      await inv(other, 'auto', '2026-12-03T10:05:00.000Z', 'completed');
      expect(await store.newestCompletedInEpisode(incidentId, EP)).toBeNull();
      const atStart = await inv(incidentId, 'auto', EP, 'completed'); // started_at = episode start counts (≥)
      expect(await store.newestCompletedInEpisode(incidentId, EP)).toBe(atStart);
    });

    it('supersedeJob sets last_error = superseded_by_reopen; completing the job keeps it', async () => {
      const incidentId = await seedIncident(db.pool);
      const jobId = randomUUID();
      await db.pool.query(`INSERT INTO investigation_jobs (id, incident_id, idempotency_key, status, attempts) VALUES ($1,$2,$3,'running',1)`,
        [jobId, incidentId, `incident:${incidentId}:followup:0`]);
      expect(await store.supersedeJob(jobId, 1)).toBe(true);
      await db.pool.query(`UPDATE investigation_jobs SET status = 'done' WHERE id = $1`, [jobId]);
      expect((await db.pool.query('SELECT status, last_error FROM investigation_jobs WHERE id = $1', [jobId])).rows[0])
        .toEqual({ status: 'done', last_error: 'superseded_by_reopen' });
    });

    it('supersedeJob is tied to the claim: a stale attempt cannot overwrite the reclaimer\'s last_error', async () => {
      const incidentId = await seedIncident(db.pool);
      const jobId = randomUUID();
      // reclaimed: attempts is now 2 and the new owner recorded a real failure reason
      await db.pool.query(`INSERT INTO investigation_jobs (id, incident_id, idempotency_key, status, attempts, last_error) VALUES ($1,$2,$3,'running',2,'boom')`,
        [jobId, incidentId, `incident:${incidentId}:followup:0`]);
      expect(await store.supersedeJob(jobId, 1)).toBe(false); // the attempt-1 worker lost its lease
      expect((await db.pool.query('SELECT last_error FROM investigation_jobs WHERE id = $1', [jobId])).rows[0].last_error).toBe('boom');
      await db.pool.query(`UPDATE investigation_jobs SET status = 'done' WHERE id = $1`, [jobId]);
      expect(await store.supersedeJob(jobId, 2)).toBe(false); // not running any more
    });
  });

  describe('listIncidentSummaries (v1.7, one query)', () => {
    const report = (validation: 'passed' | 'failed', rep: unknown = firstLiveReport) =>
      ({ report: rep, validation, violations: [], warnings: [], repair_attempted: validation === 'passed', attempts: [] });

    it('newest incident first; latest investigation + its report + a count; top_hypothesis from ReportApi', async () => {
      await db.pool.query('TRUNCATE incidents CASCADE');
      const parsed = ReportApi.safeParse(firstLiveReport);
      expect(parsed.success).toBe(true); // the fixture is a real model report
      const older = await seedIncident(db.pool, { startedAt: '2026-11-16T10:00:00.000Z' });
      const newer = await seedIncident(db.pool, { startedAt: '2026-11-16T12:00:00.000Z' });
      const empty = await seedIncident(db.pool, { startedAt: '2026-11-16T11:00:00.000Z' });
      const a = await store.createInvestigation({ incidentId: newer, jobId: null, trigger: 'auto', model: 'm', startedAt: '2026-11-16T12:01:00.000Z' });
      await store.reportSink(a.id).save({ investigation_id: a.id, ...report('failed') });
      await store.finishInvestigation(a.id, { status: 'completed', toolCalls: 3, error: null });
      const b = await store.createInvestigation({ incidentId: newer, jobId: null, trigger: 'manual', model: 'm', startedAt: '2026-11-16T12:05:00.000Z' });
      await store.reportSink(b.id).save({ investigation_id: b.id, ...report('passed') });
      await store.finishInvestigation(b.id, { status: 'completed', toolCalls: 4, error: null });
      const c = await store.createInvestigation({ incidentId: older, jobId: null, trigger: 'auto', model: 'm', startedAt: '2026-11-16T10:01:00.000Z' });

      const spy = vi.spyOn(db.pool, 'query');
      const list = await store.listIncidentSummaries();
      expect(spy).toHaveBeenCalledTimes(1); // one query, not N+1
      spy.mockRestore();

      expect(list.map((x) => x.incident.id)).toEqual([newer, empty, older]);
      for (const x of list) expect(Incident.safeParse(x.incident).success).toBe(true);
      expect(list[0]).toEqual({
        incident: await store.getIncident(newer), latest: await store.getInvestigation(b.id),
        latest_report: { validation: 'passed', repair_attempted: true, report_parsed: true, top_hypothesis: parsed.data!.hypotheses[0] ?? null },
        investigation_count: 2,
      });
      expect(list[1]).toEqual({ incident: await store.getIncident(empty), latest: null, latest_report: null, investigation_count: 0 });
      // the latest investigation is still running: no report shown
      expect(list[2]).toMatchObject({ latest: { id: c.id, status: 'running' }, latest_report: null, investigation_count: 1 });
    });

    it('a stored report that does not parse as ReportApi gives top_hypothesis null, never an error', async () => {
      await db.pool.query('TRUNCATE incidents CASCADE');
      const id = await seedIncident(db.pool);
      const inv = await store.createInvestigation({ incidentId: id, jobId: null, trigger: 'auto', model: 'm' });
      await store.reportSink(inv.id).save({ investigation_id: inv.id, ...report('failed', { status: 'nonsense' }) });
      await store.finishInvestigation(inv.id, { status: 'completed', toolCalls: 0, error: null });
      const [x] = await store.listIncidentSummaries();
      expect(x!.latest_report).toEqual({ validation: 'failed', repair_attempted: false, report_parsed: false, top_hypothesis: null });
    });

    it('an empty database gives an empty list', async () => {
      await db.pool.query('TRUNCATE incidents CASCADE');
      expect(await store.listIncidentSummaries()).toEqual([]);
    });
  });

  describe('llm_calls', () => {
    const records = async (invId: string) => {
      const rl = () => { throw Groq.APIError.generate(429, { error: { message: 'rl' } }, undefined, new Headers({ 'retry-after': '1' })); };
      const noUsage = { ...textResponse('ok'), usage: undefined };
      const rec = new MemoryRecorder();
      const p = new RecordingProvider(new GroqProvider(new FakeGroqClient([textResponse('a'), rl, noUsage]), { model: 'openai/gpt-oss-20b', reasoningEffort: null }), rec);
      for (const turn of [1, 2, 3]) {
        await p.chat({ stage: 'investigate', trace: { investigationId: invId, turn }, messages: [], tools: [], maxOutputTokens: 8 }).catch(() => {});
      }
      return rec.records;
    };

    it('toLlmCallRow() output inserts without error and reads back identical', async () => {
      const inv = await newInvestigation();
      const recs = await records(inv.id);
      const inserted: LlmCall[] = [];
      for (const r of recs) inserted.push(await store.insertLlmCall(r));
      expect(inserted.map((r) => [r.status, r.error_kind, r.input_tokens])).toEqual([['ok', null, 100], ['error', 'rate_limit', null], ['ok', null, null]]);
      expect(await store.listLlmCalls(inv.id)).toEqual(inserted);
      for (const c of await store.listLlmCalls(inv.id)) expect(LlmCall.safeParse(c).success).toBe(true);
    });

    // raw SQL, so the database CHECKs are exercised rather than zod
    const raw = async (invId: string, o: Record<string, unknown>) => {
      const base = toLlmCallRow((await records(invId))[0]!);
      const c: Record<string, unknown> = { ...base, id: randomUUID(), turn: 9, ...o };
      return db.pool.query(
        `INSERT INTO llm_calls (id, investigation_id, turn, attempt, provider, model, stage, kind, status, input_tokens, output_tokens, latency_ms, stop_reason, error_kind, error_message, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
        [c.id, c.investigation_id, c.turn, c.attempt, c.provider, c.model, c.stage, c.kind, c.status, c.input_tokens, c.output_tokens, c.latency_ms, c.stop_reason, c.error_kind, c.error_message, c.created_at]);
    };

    it('CHECK rejects an ok row with an error_kind', async () => {
      const inv = await newInvestigation();
      await expect(raw(inv.id, { status: 'ok', error_kind: 'rate_limit' })).rejects.toMatchObject({ code: '23514' });
    });
    it('CHECK rejects an ok row without a stop_reason', async () => {
      const inv = await newInvestigation();
      await expect(raw(inv.id, { status: 'ok', stop_reason: null })).rejects.toMatchObject({ code: '23514' });
    });
    it('CHECK rejects an error row without an error_kind, or with token counts', async () => {
      const inv = await newInvestigation();
      await expect(raw(inv.id, { status: 'error', error_kind: null, input_tokens: null, output_tokens: null })).rejects.toMatchObject({ code: '23514' });
      await expect(raw(inv.id, { status: 'error', error_kind: 'server', input_tokens: 5, output_tokens: null })).rejects.toMatchObject({ code: '23514' });
    });
    it('accepts a well-formed error row, and rejects a duplicate (investigation, turn, attempt)', async () => {
      const inv = await newInvestigation();
      await raw(inv.id, { status: 'error', error_kind: 'server', input_tokens: null, output_tokens: null, stop_reason: null, error_message: 'x' });
      await expect(raw(inv.id, { status: 'error', error_kind: 'server', input_tokens: null, output_tokens: null, stop_reason: null })).rejects.toMatchObject({ code: '23505' });
    });
    it('CHECK rejects error_message over 300 chars and a turn below 1', async () => {
      const inv = await newInvestigation();
      await expect(raw(inv.id, { status: 'error', error_kind: 'server', input_tokens: null, output_tokens: null, stop_reason: null, error_message: 'x'.repeat(301) })).rejects.toMatchObject({ code: '23514' });
      await expect(raw(inv.id, { turn: 0 })).rejects.toMatchObject({ code: '23514' });
    });
  });
});
