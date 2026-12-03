/**
 * The worker's job handler: one claimed investigation_jobs row → one investigations row → D's
 * investigate() over B's live tools, persisting evidence, the report and every llm_calls attempt.
 *
 * Resolve vs throw follows persistence.md §2 and the Worker contract (src/queue/worker.ts):
 *  - completed (validation passed OR failed, incl. insufficient_evidence) → resolve: job done, never retried
 *  - cancelled → resolve
 *  - failed with a non-retryable LLM error (auth, bad_request, …) → resolve: retrying cannot help
 *  - failed otherwise (retryable LLM kinds after the investigator's own retries, DB/tool-layer
 *    errors) → throw: the worker requeues until max_attempts, then dead
 *  - lease lost (the worker aborted `signal`) → resolve; no more evidence or report writes, and this
 *    run closes its OWN row as failed('worker_lost') (only if still running). It cannot rely on the
 *    reclaimer: on the last attempt the reclaiming worker marks the job dead without running a
 *    handler, so nobody else would ever close the row. llm_calls rows are still written: those
 *    provider attempts happened and were paid for (persistence.md §1).
 *    Known window (docs/known-gaps.md): the abort is seen only at the next heartbeat, and a write
 *    already in flight completes.
 * The LLM error kind is read with the investigator's parseOutcomeError (the inverse of the
 * describeError that wrote it), never by parsing the string here.
 */
import { RETRYABLE_LLM_ERRORS, type Incident } from '@traceops/contracts';
import { parseOutcomeError } from '../investigator/investigate.ts';
import type { CallRecorder, LlmProvider } from '../llm/index.ts';
import type { CreateTools, EvidenceSink, Investigate, InvestigationOutcome, InvestigationRow } from '../seams.ts';
import type { ReportRow } from '../report/generate.ts';
import type { Job } from '../queue/queue.ts';
import type { JobHandler } from '../queue/worker.ts';
import { PgCallRecorder, type LlmCallSink } from './pg-recorder.ts';

/** The PgInvestigationStore methods the handler uses (narrow, so tests can see what is touched). */
export type HandlerStore = LlmCallSink & {
  failRunningForJob(jobId: string): Promise<number>;
  getIncident(id: string): Promise<Incident | null>;
  getInvestigation(id: string): Promise<InvestigationRow | null>;
  createInvestigation(i: { incidentId: string; jobId: string | null; trigger: InvestigationRow['trigger']; model: string; startedAt?: string; followsInvestigationId?: string | null }): Promise<InvestigationRow>;
  newestCompletedInEpisode(incidentId: string, episodeStartedAt: string): Promise<string | null>;
  supersedeJob(jobId: string, attempts: number): Promise<boolean>;
  finishInvestigation(id: string, f: { status: 'completed' | 'failed' | 'cancelled'; toolCalls: number; error: string | null }): Promise<void>;
  evidenceSink(investigationId: string): EvidenceSink;
  reportSink(investigationId: string): { save(row: ReportRow): Promise<void> };
};

export type HandlerLog = (level: 'info' | 'warn' | 'error', msg: string, fields?: Record<string, unknown>) => void;

export type HandlerDeps = {
  store: HandlerStore;
  investigate: Investigate;
  createTools: CreateTools;
  /** Builds the configured provider around this job's recorder (createLlmProvider in production). */
  makeProvider: (recorder: CallRecorder) => LlmProvider;
  prometheusUrl: string;
  lokiUrl: string;
  now?: () => Date;
  log?: HandlerLog;
};

/**
 * `incident:<id>:auto` and `incident:<id>:reopen:<n>` come from the detector (auto);
 * `incident:<id>:followup:<n>` from a resolve (v1.8); `:manual:<uuid>` from a user.
 */
export function jobTrigger(key: string): InvestigationRow['trigger'] {
  if (/:auto$|:reopen:\d+$/.test(key)) return 'auto';
  if (/:followup:\d+$/.test(key)) return 'followup';
  return 'manual';
}

/** The episode `<reopen_count>` of a follow-up job key, or null for any other key. */
export const followupEpisode = (key: string): number | null => {
  const m = /:followup:(\d+)$/.exec(key);
  return m ? Number(m[1]) : null;
};

/** Whether a finished outcome should make the worker retry the job (persistence.md §2). */
export function shouldRetry(o: InvestigationOutcome): boolean {
  if (o.status !== 'failed') return false;
  const kind = parseOutcomeError(o.error)?.llmKind ?? null;
  return kind === null || RETRYABLE_LLM_ERRORS.includes(kind);
}

export class RetryableInvestigationFailure extends Error {
  constructor(readonly investigationId: string, detail: string | null) {
    super(`investigation ${investigationId} failed (retryable): ${detail ?? 'unknown'}`);
    this.name = 'RetryableInvestigationFailure';
  }
}

export function makeJobHandler(d: HandlerDeps): JobHandler {
  const now = d.now ?? (() => new Date());
  const log = d.log ?? ((level, msg, f) => console[level === 'info' ? 'log' : level](`[handler] ${msg}`, f ?? ''));

  return async (job: Job, signal: AbortSignal) => {
    const lost = () => signal.aborted;
    /** Every write of this run goes through here: once the lease is lost it is dropped, not sent. */
    const guarded = <A extends unknown[], R>(what: string, fn: (...a: A) => Promise<R>) => async (...a: A): Promise<R | undefined> => {
      if (lost()) { log('warn', `lease lost: ${what} not written`, { job: job.id }); return undefined; }
      return fn(...a);
    };

    /** Lease lost: close this run's own row (no-op if the reclaimer already closed it). */
    const closeLost = async (investigationId: string, toolCalls: number) => {
      log('warn', 'lease lost: stopped; closing this run as failed(worker_lost)', { job: job.id, investigation: investigationId });
      await d.store.finishInvestigation(investigationId, { status: 'failed', toolCalls, error: 'worker_lost' })
        .catch((e) => log('error', 'could not close the lost run', { investigation: investigationId, error: e instanceof Error ? e.message : String(e) }));
    };

    // A reclaimed job's previous attempt may still look `running`: its worker is gone.
    const closed = await d.store.failRunningForJob(job.id);
    if (closed > 0) log('warn', 'closed investigations of a lost worker', { job: job.id, closed });

    const incident = await d.store.getIncident(job.incident_id);
    if (!incident) throw new Error(`job ${job.id}: incident ${job.incident_id} not found`);

    // v1.8 follow-up (detection.md §4): stale if the incident reopened after it was enqueued; the
    // reopen has its own job. Otherwise link it to the newest completed investigation of the
    // episode as it stands now (none yet, e.g. the initial one is still running → null; no waiting).
    // The follow-up never reads that investigation: investigate() below gets nothing from it.
    const trigger = jobTrigger(job.idempotency_key);
    let followsInvestigationId: string | null = null;
    if (trigger === 'followup') {
      const episode = followupEpisode(job.idempotency_key);
      if (incident.reopen_count !== episode) {
        if (!(await d.store.supersedeJob(job.id, job.attempts))) { log('warn', 'lease lost: superseded_by_reopen not written', { job: job.id }); return; }
        log('info', 'follow-up superseded by a reopen; no investigation', { job: job.id, incident: incident.id, job_episode: episode, reopen_count: incident.reopen_count });
        return;
      }
      followsInvestigationId = await d.store.newestCompletedInEpisode(incident.id, incident.started_at);
    }

    if (lost()) { log('warn', 'lease lost before the investigation started', { job: job.id }); return; }
    // not guarded: every provider attempt that happened gets its llm_calls row, lease or not
    const recorder = new PgCallRecorder(d.store, (m, f) => log('warn', `llm_calls ${m}`, f));
    const provider = d.makeProvider(recorder);
    const inv = await d.store.createInvestigation({ incidentId: incident.id, jobId: job.id, trigger, model: provider.model, followsInvestigationId });
    log('info', 'investigation started', { job: job.id, attempt: job.attempts, investigation: inv.id, incident: incident.id, trigger, follows: followsInvestigationId, provider: provider.name, model: provider.model });

    const evidence = d.store.evidenceSink(inv.id);
    const reports = d.store.reportSink(inv.id);
    let outcome: InvestigationOutcome;
    try {
      outcome = await d.investigate({
        investigationId: inv.id,
        incident,
        investigationStart: now().toISOString(),
        provider,
        createTools: d.createTools,
        evidence: { append: async (row) => { await guarded('evidence row', (r: typeof row) => evidence.append(r))(row); } },
        reports: { save: async (row) => { await guarded('report', (r: typeof row) => reports.save(r))(row); } },
        // a lost lease is a cancel: checked before each model turn and tool call (persistence.md §3)
        isCancelled: async () => lost() || ((await d.store.getInvestigation(inv.id))?.cancel_requested ?? false),
        prometheusUrl: d.prometheusUrl,
        lokiUrl: d.lokiUrl,
      });
    } catch (e) {
      // investigate() is not expected to throw; if it does, close the row and let the worker retry.
      await recorder.flush();
      if (lost()) { await closeLost(inv.id, 0); return; }
      await d.store.finishInvestigation(inv.id, { status: 'failed', toolCalls: 0, error: 'handler_error' }).catch(() => undefined);
      throw e;
    }

    const { failures } = await recorder.flush();
    if (lost()) { await closeLost(inv.id, outcome.toolCalls); return; }
    if (failures > 0) log('warn', 'some llm_calls rows were not written', { investigation: inv.id, failures });
    await d.store.finishInvestigation(inv.id, { status: outcome.status, toolCalls: outcome.toolCalls, error: outcome.error });
    log('info', 'investigation finished', { investigation: inv.id, status: outcome.status, validation: outcome.report?.validation ?? null, tool_calls: outcome.toolCalls, error: outcome.error });

    if (shouldRetry(outcome)) throw new RetryableInvestigationFailure(inv.id, outcome.error);
  };
}
