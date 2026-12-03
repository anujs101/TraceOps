import { randomUUID } from 'node:crypto';
import type { Queryable } from '../db/pool.ts';

export const autoJobKey = (incidentId: string): string => `incident:${incidentId}:auto`;
/** detection.md §4 (v1.7): each reopen is a new episode with its own job. */
export const reopenJobKey = (incidentId: string, reopenCount: number): string => `incident:${incidentId}:reopen:${reopenCount}`;
/** detection.md §4 (v1.8): each resolve enqueues one follow-up of the episode it ends (idempotent per episode). */
export const followupJobKey = (incidentId: string, reopenCount: number): string => `incident:${incidentId}:followup:${reopenCount}`;

/**
 * persistence.md §2: `ON CONFLICT DO NOTHING` on the idempotency key.
 * Returns the new job id, or null when a job with this key already exists.
 * Takes any Queryable so the detector can enqueue inside its incident transaction.
 */
export async function enqueueJob(q: Queryable, incidentId: string, idempotencyKey: string): Promise<string | null> {
  const r = await q.query(
    `INSERT INTO investigation_jobs (id, incident_id, idempotency_key, status)
     VALUES ($1, $2, $3, 'queued') ON CONFLICT (idempotency_key) DO NOTHING RETURNING id`,
    [randomUUID(), incidentId, idempotencyKey]);
  return r.rows[0]?.id ?? null;
}
