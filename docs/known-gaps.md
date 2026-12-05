# Known gaps

## Final state (v1.0, 2026-12-05)
- **Done:** Tier 1, the phase 1 close-out (contracts v1.7; G, H, I) and phase 2 (contracts v1.8; M, J, K, and the pre-registered eval). Nothing is in progress, and no session branch is open for work.
- **Phase 2 result: FAIL** ([`docs/runs/EVAL-phase2.md`](runs/EVAL-phase2.md)). Two engineering fixes were not the bottleneck:
  - finer resolution: measured, and no lead exists ([`MEASURE.md`](runs/MEASURE.md))
  - the follow-up after recovery: 0/5 on S2

  The bottleneck is the model's evidence selection. 2/5 S2 follow-ups never queried an event-loop metric, and a third queried only delay, so 3/5 never saw event-loop utilisation.
- **Validated ≠ correct.** Validation proves binding, not cause: 8 phase 2 S2 reports validated with `db_pool_exhaustion` on top and were graded misattributed. Ground-truth grading (`gradeRun`) is the correctness measure.
- **Next (not started):**
  1. code-enforced resource coverage, pre-registered before any build
  2. scenario breadth ([`docs/proposals/phase3-scenario-breadth.md`](proposals/phase3-scenario-breadth.md))
- The items below are the remaining recorded gaps, with their status as of their last update. Open items are accepted, not in progress.

---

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
- **[ADDRESSED by phase 2's follow-up, did not help: `EVAL-phase2.md`]** **S2's distinguishing signal comes after the investigation.** scenario-db-pool.md names "the pool recovers when load drops" as the S1/S2 discriminator. The load drop happens ≥ 3 min after detection, but the investigation finishes ~36 s after detection (`docs/runs/s2-20261119T144936Z`), so the investigator can never observe recovery.
- **[MEASURED, DROPPED: session M, merge `57c8e99`]** Finer resolution measured and dropped — S2's fault is on from process start, so all signals saturate in the first sample (0–1 interval lead at 1 s; rule needed ≥2 in ≥4/5). Drop→resolve 104–120 s in 5 of 6 S2 runs. Details: [`docs/runs/MEASURE.md`](runs/MEASURE.md). Original note: **Onsets tie at 5 s resolution.** At `CPU_ITER=400000`, `pool_used`, `pool_pending`, `eventloop_delay_p99` and `eventloop_utilization` all leave baseline at the same 5 s step (14:54:22 in `s2-20261119T144936Z`), with latency, `pool_wait_p95` and `db_operation_p95` one step later. Onset order alone cannot separate cause from effect; only utilisation-vs-queueing can.
- **[BUILT in phase 2 (J, K) and EVALUATED: 0/5 on S2]** A follow-up investigation after recovery that re-checks the open hypotheses against what recovered. Pool and event loop recover within the same 0–10 s, so the recovery fits the pool story too ([`EVAL-phase2.md`](runs/EVAL-phase2.md)).
- **[OPEN, next step] The investigator does not reliably query the discriminating signal.** 3/5 S2 follow-ups never looked at event-loop utilisation. The proposed fix is code-enforced resource coverage, to be pre-registered before any build.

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
- **[H] The ~450-char summary target: one live data point (2026-12-03).** The close-out run `docs/runs/s1-20261203T051204Z` produced a 545-char summary: under the 600 limit, above the ~450 target, and near the old median. One run says nothing about the distribution. Original note: The investigator prompt asks for a summary of about 450 characters (600 is the hard V0 limit, v1.7), and the V0 repair text points at the measured length. Neither has been run against a live model. Its effect on real summary lengths is unknown until the next eval round. The baseline for comparison is 17 stored summaries, 395–605 chars, median 513 (`docs/proposals/report-summary-length.md`).
- **[proposal] `log_volume`'s first point counts one step before the window.** Loki counts `(t − step, t]`, so the point at `start` includes up to one `step_s` (60 s in S1/S2) of lines from before the window. The v1.7 wording "the true count over the window" overstates this (`docs/proposals/tools-log-volume-boundary.md`).

## Phase 1 close-out: DONE (2026-11-22)
G, H and I are merged and verified on main: `/verify` typecheck clean x4, contracts 131, demo-service 16, app 616, web 67, 0 skipped. The real-stack smoke ran on the API and UI against compose Postgres, with no LLM and no scenario run. Remaining gaps:
- **[proposal v1.8] `top_hypothesis: null` is ambiguous.** It means either "unparseable" or "zero hypotheses" (`docs/proposals/summary-report-parsed-flag.md`). The interim UI rule: passed + null → "No hypothesis", failed + null → "Report unreadable". Not seen on real data: all 17 stored reports parse and have at least one hypothesis.
- **[proposal v1.8, fixed in the UI] `listInvestigations` order is not in the seam.** Pg returns oldest first. The incident page now sorts newest first itself (`2e7fcac`).
- **RESOLVED 2026-12-03: "repair fixed" seen on real data.** The live close-out run `docs/runs/s1-20261203T051204Z` stored 2 attempts. Round 0 failed with 2×V3 (bare numbers in `timeline.2.event`) and round 1 passed with 0 violations. The investigation page shows the "repair fixed" line (`docs/assets/phase1-03-repair-fixed.png`). The 17 older reports still have `attempts = []`.
- **The compose DB is now at migration 002** (applied by the smoke). The pre-002 backup is `~/TraceOps-video/db-before-002.dump`. Restore steps are in `docs/handoff/main.md`.
- **Stored `validation` differs from the v1.7 re-validation.** The DB still says 6/17 passed for the 17 pre-v1.7 runs (7/18 with the close-out run), while `docs/runs/EVAL.md` re-validated under v1.7 flips `s1-20261119T104115Z` and `s1-20261119T174053Z` to failed (read-only re-validation). The UI shows the stored value.
- **I-review nits, not fixed:**
  - `apps/web/scripts/load-run.ts` parses `evidence.json`, `report.json` and `llm_calls.json` outside its try, so one bad run crashes the dev API (dev only).
  - Chart shading is dropped when the incident split falls at or before the first point (`apps/web/src/ui/Chart.tsx`).
  - The repair-fixed diff matches by rule+path only, so duplicate rule+path pairs collapse.
  - `vite.config.ts` reads `.env` from cwd, not from `apps/web`.
  - The sidebar "Updated hh:mm:ss" has no UTC suffix.
  - The memory store has no `id` tie-break in its sorts.
- **Sidebar off the list:** it is frozen once loaded, which is spec I's intent. It now retries every 10 s only while it has no data.

## Added after the J merge (phase 2, 2026-12-03, `88aab5a`)
- **[J, by design] A follow-up claimed while the episode's initial investigation is still running is unlinked.**
  - `follows_investigation_id` is set once, at claim time, to the newest **completed** investigation of the episode (persistence.md §1 v1.8). If the initial one is still queued or running, the follow-up gets NULL and runs anyway: no waiting, no back-fill.
  - This can happen with several workers, or when an incident opens and resolves before the initial job finishes.
  - It does not happen in S1/S2: the initial investigation finishes about 37 s after detection, minutes before the resolve.
  - Pinned by a test: `handler.test.ts` "claimed while the initial investigation is still running".
  - The follow-up never reads its parent, so its report is unaffected. Only the UI/eval pairing loses the link. `pickConclusion` works on `started_at`, not on the link.
- **[J, /code-review] Stale follow-up race between "rule pending" and the reopen write.** A follow-up is superseded only if `reopen_count` has already moved when it is claimed.
  - If the rule goes pending again within `reopen_window_s` and the follow-up is claimed before the reopen is written, it runs with the "Resolved at" line while the incident is about to reopen.
  - Its `started_at` then falls inside the new episode, so the new episode's follow-up may link to it, and `pickConclusion` counts it there.
  - **Not hit by the eval protocol:** after the rollback the service stays healthy, so there is no reopen.
  - A fix needs the episode boundary at claim time (a design change, v1.9 if ever).
- **[J, /code-review] Baseline wording is chosen by `resolved_at`, not by window lengths.**
  - An open incident investigated late (a manual re-run, or a retried auto job minutes after detection) still gets "(same length, immediately before)", which is false under v1.8.
  - The `query_metric` tool description also still says "the equal period just before it", which a follow-up's system prompt contradicts.
  - Both are left alone because the initial prompt and the tool schemas must stay byte-identical for the paired phase 2 eval (`docs/runs/EVAL-phase2.md`). Proposal after the eval.
- **[J, fixed in `2ff69d5`] `supersedeJob` was not tied to the claim.** It now writes only for `status='running' AND attempts=$n`, like the queue's other job writes.
- **RESOLVED by the J runner merge (`a1064a4`): runner §5.6 and the live S2 run.** The runner drops until resolved (cap 480 s), rolls back and waits for follow-ups, and S2 records `resolved_under_fault`. The live S2 run `docs/runs/s2-20261204T035626Z` was valid and resolved under the fault 110 s after the drop, with an auto investigation and a linked follow-up, both validated.
- **RESOLVED by the K merge (`9053063`):** follow-up investigations were labelled "manual" in the web UI.

## Added after the K merge (phase 2, 2026-12-03, `9053063`)
- **[K, /code-review] The incident list shows the latest report, not the conclusion.**
  - The summary seam carries only `latest_report`, so after a failed follow-up the list row shows that report (e.g. CPU saturation / failed), while the incident page's Conclusion card shows the validated initial report.
  - Fixing it needs a seam field (`IncidentSummary.conclusion`, or a server-side `pickConclusion`). Proposal after the eval.
- **RESOLVED by the J runner merge (`a1064a4`): the live-run screenshot.** `docs/assets/phase2-followup.png` is a real screenshot of the incident page from `s2-20261204T035626Z`, showing both investigations. Use it, not the seed images.
- **[K] The two `*-seed.png` screenshots are seed data, not a live run.** `docs/assets/phase2-followup-seed.png` and `phase2-followup-agrees-seed.png` come from the dev fixture server and carry no mark inside the image; only the `-seed` filename says so. For a real run see `phase2-followup.png`.
  - The "revised" seed pair puts a validated `cpu_saturation` follow-up over S1 fixtures. It is illustrative only, and S1 grading would call it misattributed.
- **[K] `TRACEOPS_DEV_PORT`** sets the port of the dev fixture server (`src/api/dev-server.ts`) only. It is not an app setting, and `environment.md` §4 is unchanged.
- **RESOLVED by `efa0bc8`: `docs/assets/` ownership.** Every session branch may now write `docs/assets/`, and the guard hook reads it from OWNERSHIP.md.

## Added after the M merge (phase 2, 2026-12-04, `57c8e99`)
Review fixes are in `b71182c` (build log `docs/build-log/session-M-measure.md`). Left as they are:
- **[M, contract-guardian should-fix] One hand-typed PromQL selector.** `onsets-cli.ts` reads the raw ELU sample times with `` `${METRICS.eventLoopUtilization}{service_name="${SERVICE}"}[<span>s]` ``. The name and service come from the contract, but the selector shape does not come from `renderPromql`. It is needed because `query_range` returns a regular grid, not the raw timestamps. It is measurement-only, and no runtime path uses it.
- **[M, /code-review] demo-service imports traceops detector source by relative path** (`state-machine.ts`, `config.ts`, `detector.ts`). Their dependencies (`yaml`, pg) resolve only because npm hoists them. Spec M §4 allowed `state-machine.ts`.
- **[M, /code-review] Sample spacing is computed over merged series.** The raw ELU selector can return both the old and new `service_instance_id`, so gaps near the deploy can be understated. This does not affect the decision rule, which uses onsets, not spacing.
- **[M, /code-review] The replay and onset unit tests use synthetic `Sample[]` series** as inputs to pure functions. The live-detector comparison uses the S1/S2 fixtures.
- **[M] The export-interval parse rule is written twice** (`src/otel.ts` and `scripts/measure/knobs.ts`). Both copies are tested.
- **Per-run `app.log` / `recover-app.log` (57 MB) are git-ignored** and stay on disk in the M worktree's run directories only.
