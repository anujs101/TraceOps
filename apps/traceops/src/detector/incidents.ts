import { createHash, randomUUID } from 'node:crypto';
import type pg from 'pg';
import type { Incident } from '@traceops/contracts';
import { withTransaction, type Queryable } from '../db/pool.ts';
import { autoJobKey, enqueueJob, followupJobKey, reopenJobKey } from '../queue/enqueue.ts';

export type TriggerEntry = Incident['trigger'][number];
export type Severity = Incident['severity'];

export type OpenRequest = {
  service: string;
  group: string;
  /** every rule id of the group: severity is computed from the trigger written against these (detection.md §5) */
  ruleIds: string[];
  /** first breaching evaluation (earliest `since` among firing rules) */
  startedAt: string;
  /** the evaluation at which fire_after was reached */
  detectedAt: string;
  trigger: TriggerEntry[];
  reopenWindowS: number;
};

export type OpenResult = { action: 'opened' | 'updated' | 'reopened'; incidentId: string; jobId: string | null };

export type EnqueueFn = (q: Queryable, incidentId: string, key: string) => Promise<string | null>;

/** detection.md §4: fingerprint = sha256(service + ":" + group). */
export const fingerprintOf = (service: string, group: string): string =>
  createHash('sha256').update(`${service}:${group}`).digest('hex');

/** detection.md §5: critical iff the trigger covers every rule in the group. */
export function severityOf(trigger: TriggerEntry[], ruleIds: string[]): Severity {
  const fired = new Set(trigger.map((t) => t.rule_id));
  return ruleIds.every((id) => fired.has(id)) ? 'critical' : 'warning';
}

/** Existing entries keep their order; an entry for the same rule_id is replaced in place; new rules are appended. */
export function mergeTrigger(existing: TriggerEntry[], incoming: TriggerEntry[]): TriggerEntry[] {
  const byId = new Map(incoming.map((t) => [t.rule_id, t]));
  const kept = existing.map((t) => byId.get(t.rule_id) ?? t);
  const seen = new Set(existing.map((t) => t.rule_id));
  return [...kept, ...incoming.filter((t) => !seen.has(t.rule_id))];
}

export class IncidentManager {
  constructor(private readonly pool: pg.Pool, private readonly enqueue: EnqueueFn = enqueueJob) {}

  /**
   * Open (+ enqueue, in the same transaction), update the open one, or reopen a
   * recently resolved one. The partial unique index makes a duplicate open impossible;
   * a race on it falls back to updating the incident that won.
   * Reopen (detection.md §4, v1.7) is a new episode: `started_at`/`detected_at` move to it,
   * `first_started_at` stays, and it enqueues `incident:<id>:reopen:<reopen_count>` in the same
   * transaction (a retried transaction repeats the same count, so the key stays idempotent).
   */
  async openOrUpdate(req: OpenRequest): Promise<OpenResult> {
    const fp = fingerprintOf(req.service, req.group);
    const trigger = JSON.stringify(req.trigger);
    return withTransaction(this.pool, async (c) => {
      // The open row is locked: merge into what it has (detection.md §4) instead of overwriting it.
      // Trigger entries merge by rule_id (the new observation wins). Severity comes from the merged
      // trigger, not from this process's episode, so it is right after a restart; it never downgrades while open.
      const update = async (id: string): Promise<OpenResult> => {
        const cur = (await c.query('SELECT "trigger", severity FROM incidents WHERE id = $1', [id])).rows[0];
        const merged = mergeTrigger(cur.trigger as TriggerEntry[], req.trigger);
        const severity: Severity = cur.severity === 'critical' ? 'critical' : severityOf(merged, req.ruleIds);
        await c.query('UPDATE incidents SET "trigger" = $2::jsonb, severity = $3 WHERE id = $1', [id, JSON.stringify(merged), severity]);
        return { action: 'updated', incidentId: id, jobId: null };
      };

      const open = await c.query(`SELECT id FROM incidents WHERE fingerprint = $1 AND status = 'open' FOR UPDATE`, [fp]);
      if (open.rows[0]) return update(open.rows[0].id);

      const recent = await c.query(
        `SELECT id FROM incidents WHERE fingerprint = $1 AND status = 'resolved'
           AND resolved_at >= $2::timestamptz - make_interval(secs => $3)
         ORDER BY resolved_at DESC LIMIT 1 FOR UPDATE`,
        [fp, req.detectedAt, req.reopenWindowS]);
      if (recent.rows[0]) {
        const id: string = recent.rows[0].id;
        const upd = await c.query(
          `UPDATE incidents SET status = 'open', resolved_at = NULL, reopen_count = reopen_count + 1,
             started_at = $4, detected_at = $5, "trigger" = $2::jsonb, severity = $3
           WHERE id = $1 RETURNING reopen_count`,
          [id, trigger, severityOf(req.trigger, req.ruleIds), req.startedAt, req.detectedAt]);
        const jobId = await this.enqueue(c, id, reopenJobKey(id, upd.rows[0].reopen_count));
        return { action: 'reopened', incidentId: id, jobId };
      }

      const id = randomUUID();
      const ins = await c.query(
        `INSERT INTO incidents (id, fingerprint, service, "group", status, severity, first_started_at, started_at, detected_at, resolved_at, reopen_count, "trigger")
         VALUES ($1,$2,$3,$4,'open',$5,$6,$6,$7,NULL,0,$8::jsonb)
         ON CONFLICT (fingerprint) WHERE status = 'open' DO NOTHING RETURNING id`,
        [id, fp, req.service, req.group, severityOf(req.trigger, req.ruleIds), req.startedAt, req.detectedAt, trigger]);
      if (!ins.rows[0]) { // lost a race with another detector
        const won = await c.query(`SELECT id FROM incidents WHERE fingerprint = $1 AND status = 'open' FOR UPDATE`, [fp]);
        return update(won.rows[0].id);
      }
      const jobId = await this.enqueue(c, id, autoJobKey(id));
      return { action: 'opened', incidentId: id, jobId };
    });
  }

  /**
   * Resolve the open incident of this group, if any, and enqueue its follow-up
   * `incident:<id>:followup:<reopen_count>` in the same transaction (detection.md §4, v1.8).
   * A retried transaction repeats the same count, so the key stays idempotent. Returns the id.
   */
  async resolve(service: string, group: string, at: string): Promise<string | null> {
    return withTransaction(this.pool, async (c) => {
      const r = await c.query(
        `UPDATE incidents SET status = 'resolved', resolved_at = $2 WHERE fingerprint = $1 AND status = 'open' RETURNING id, reopen_count`,
        [fingerprintOf(service, group), at]);
      const row = r.rows[0];
      if (!row) return null;
      await this.enqueue(c, row.id, followupJobKey(row.id, row.reopen_count));
      return row.id as string;
    });
  }

  /** Groups that have an open incident (used to seed state after a restart). */
  async openGroups(): Promise<{ service: string; group: string }[]> {
    const r = await this.pool.query(`SELECT service, "group" FROM incidents WHERE status = 'open'`);
    return r.rows;
  }
}
