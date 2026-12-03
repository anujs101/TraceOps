/**
 * DEV ONLY: the read API on port 4000 over an in-memory store seeded from the
 * S1 fixtures and the v1.8 follow-up pairs (no Postgres, no Groq, no network calls).
 *   npx tsx apps/traceops/src/api/dev-server.ts
 * TRACEOPS_DEV_PORT overrides the port for this dev server only (e.g. 4100 next to a real API);
 * it is not a runtime setting of the app (environment.md §4 is unchanged).
 */
import { PORTS } from '@traceops/contracts';
import { MemoryStore } from './memory-store.ts';
import { seedS1 } from './dev/seed-s1.ts';
import { seedFollowup } from './dev/seed-followup.ts';
import { startApi } from './server.ts';

const store = new MemoryStore();
await seedS1(store);
await seedFollowup(store);
const port = Number(process.env.TRACEOPS_DEV_PORT) || PORTS.traceopsApi; // K: TRACEOPS_DEV_PORT=4100 for the dev API
await startApi(store, { port, log: (l) => console.error(l) });
console.log(`TraceOps dev API (fixture store) on http://127.0.0.1:${port}/api/incidents`);
