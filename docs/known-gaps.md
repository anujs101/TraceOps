# Known gaps (Wave 2, after the first live S1 run)

**Close-out triage (2026-11-22):** each gap is tagged `[v1.7 → session]` (needs the contracts v1.7 bundle, `docs/proposals/contracts-v1.7.md`), `[session, no contract change]`, `RESOLVED` or `deferred`. Sessions: `docs/specs/G-core.md`, `H-tools-report.md`, `I-ui-api.md`.

These are recorded and not fixed. Each one is either a deliberate deferral or waits on a decision.

## Evaluation tooling
- **[G, no contract change]** **The scenario runner overwrites a tracked file.** `apps/demo-service/scripts/run-scenario.ts` writes `apps/demo-service/runs/S1-summary.json` (and `S2-summary.json`). `S1-summary.json` is session A's committed acceptance evidence, and each live run overwrites it (first seen on 2026-11-19; restored with `git checkout`). The runner should write to a timestamped path, for example `runs/S1-<UTC>-summary.json`, and leave the committed evidence alone. For now, run records go to `docs/runs/s1-<UTC>/`. After each run, restore A's file with `git checkout apps/demo-service/runs/S1-summary.json`.

## Detector (session C)
- **[G, no contract change]** **Restart severity.** After a detector restart, a merged trigger can cover every rule in the group while severity stays `warning` (`apps/traceops/src/detector/incidents.ts`, detection.md §5).
- **[v1.7 → G]** **Reopen job key.** A reopened incident reuses `incident:<id>:auto`, so it is never investigated again (`docs/proposals/detection-reopen-job-key.md`).

## Worker / queue (session C)
- **[G: closed 2026-11-22, see the lost-lease window below]** **Stale handler after a lost lease.** The worker does not abort a handler whose lease was lost, so a reclaim can run it concurrently. The job handler closes the stale investigation row as `failed('worker_lost')` on reclaim, but not the concurrent writes.

## Tools (session B)
- **[v1.7 → H]** **Step size.** Windows of 59–60 min get a step over 60 s, so `log_volume` sums under-count and `query_metric` samples `rate[1m]` at 75 s (`docs/proposals/tools-step-size.md`).
- **[H, no contract change]** **Timeout retries.** Backend timeouts are retried as network errors (tools.md §1 says "network error"), so the worst case is about 10 s per call.

## LLM layer
- **[v1.7, docs only: closed]** **`<tool_data call_id>` vs `evidence_id`.** The wrapper attribute differs from tools.md §1. It is cosmetic, because every output carries `evidence_id` (`docs/proposals/investigator-tool-data-wrapper.md`).
- **[v1.7, docs only: closed]** **DeepSeek in the contract.** environment.md §6 "DeepSeek specifics" is still marked open: the structured mode (a forced strict `submit_report` tool), the error mapping and the confirmed model id need a `contracts/*` amendment. DeepSeek error codes have not been seen live.

## Demo service (session A)
- **[RESOLVED 2026-11-19, build log 16:36]** **`POST /orders` connection leak outside the fault.** If the stock-check query throws, the client is never released, under every `FAULT` value (`apps/demo-service/src/app.ts`). Fix this before S2 or evaluation runs.

## Evaluation design (S2)
- **[deferred: eval design]** **S2's distinguishing signal comes after the investigation.** scenario-db-pool.md names "the pool recovers when load drops" as the S1/S2 discriminator. The load drop happens ≥ 3 min after detection, but the investigation finishes ~36 s after detection (`docs/runs/s2-20261119T144936Z`), so the investigator can never observe recovery.
- **[deferred: eval design]** **Onsets tie at 5 s resolution.** At `CPU_ITER=400000`, `pool_used`, `pool_pending`, `eventloop_delay_p99` and `eventloop_utilization` all leave baseline at the same 5 s step (14:54:22 in `s2-20261119T144936Z`), with latency, `pool_wait_p95` and `db_operation_p95` one step later. Onset order alone cannot separate cause from effect; only utilisation-vs-queueing can.
- **Tier 2 idea (not built):** a follow-up investigation after recovery (or after the load drop) that re-checks the open hypotheses against what recovered and what did not.

## Added at close-out (2026-11-22)
- **[v1.7 → G, H, I]** Per-attempt validator results are not stored (`docs/proposals/report-attempt-violations.md`).
- **[v1.7]** A version string followed by `).` is flagged as a bare number (`docs/proposals/quantities-trailing-punctuation.md`).
- **[v1.7 → H]** The model is never told the 600-char summary limit (`docs/proposals/report-summary-length.md`).
- **[v1.7]** V3 doesn't check timeline placeholders (`docs/proposals/validator-timeline-placeholders.md`).
- **[v1.7 → G, I]** The incident list is N+1 and all-or-nothing (`docs/proposals/api-incident-summary.md`).
- **[I, no contract change]** The F-review leftovers in `docs/runs/OVERNIGHT.md`.

## Added after the G/H merges (2026-11-22)
- **Lost-lease window (accepted; session G's reasoning).**
  - The worker aborts a handler only when a heartbeat reports the claim gone, so a stale run can keep going for **up to one heartbeat interval (30 s)** after its lease expired.
  - A write that is **already in flight** when the abort fires still completes. The handler checks the signal before each write, not during it.
  - After the abort, the stale run writes nothing more except its `llm_calls` rows (paid provider attempts) and closing its own row as `failed('worker_lost')`. `finishInvestigation` only updates a `running` row, so a stale run can never overwrite the reclaimer's status.
  - **Why accepted:** the lease (5 min) outlives the 3-min investigation budget. A lease therefore expires only when the heartbeats themselves fail, and closing the window fully would need a lease check inside every write.
  - **Wider case (code-review nit):** a heartbeat that **throws** (DB unreachable) only logs and never aborts. During a DB outage longer than the lease, the stale handler keeps running until the first heartbeat after recovery returns false. A fix would abort once the time since the last successful heartbeat approaches the lease.
- **[H] The ~450-char summary target is untested live.** The investigator prompt asks for a summary of about 450 characters (600 is the hard V0 limit, v1.7), and the V0 repair text points at the measured length. Neither has been run against a live model. Its effect on real summary lengths is unknown until the next eval round. The baseline for comparison is 17 stored summaries, 395–605 chars, median 513 (`docs/proposals/report-summary-length.md`).
- **[proposal] `log_volume`'s first point counts one step before the window.** Loki counts `(t − step, t]`, so the point at `start` includes up to one `step_s` (60 s in S1/S2) of lines from before the window. The v1.7 wording "the true count over the window" overstates this (`docs/proposals/tools-log-volume-boundary.md`).
