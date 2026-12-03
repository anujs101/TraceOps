# TraceOps MVP contracts — v1.8 (2026-12-03; v1.7 2026-11-22; v1.6 2026-11-20; v1.5 2026-11-19; v1.4 2026-11-19; v1.3 2026-11-19; v1.2 2026-11-19; v1.1 2026-11-18; v1 frozen 2026-11-17)

These are the boundaries that let the demo-service and TraceOps be built **in parallel**. A build session may depend only on these files and on `@traceops/contracts`, never on another session's implementation.

**Executable contracts:** `packages/contracts` (zod schemas, templates, grading and numeric-grounding rules, real fixtures). Its test suite must pass. Where this markdown and the package disagree, that's a bug: fix both in one commit.

| File | Defines | Produced by → consumed by |
|---|---|---|
| [environment.md](environment.md) | ports, containers, ownership, runtime conventions, env vars, fixture rules | everyone |
| [telemetry.md](telemetry.md) | resource attributes, metric names and sources, log fields, required logging behaviour | demo-service → detector, tools |
| [scenario-db-pool.md](scenario-db-pool.md) | S1 (leak) and S2 (CPU cause-vs-effect), validity gate, grading | demo-service + eval → everyone |
| [detection.md](detection.md) | symptom rules, rule state machine, incident record, windows | detector → worker |
| [tools.md](tools.md) | tool schemas (API layer + checked layer), templates, log allowlist, stats keys | tool layer → investigator |
| [evidence-and-report.md](evidence-and-report.md) | evidence, report, numeric grounding, validator V0–V8 | investigator → validator, UI |
| [persistence.md](persistence.md) | tables, job queue, state machines | TraceOps internals |

## v1.1 amendments (2026-11-18): provider-neutral LLM layer
Only these changed relative to frozen v1 (`05cad4a`). Everything else is identical.
- `persistence.md` §1a: `llm_calls` gains `attempt, provider, stage, kind, status, request_id, tool_call_count, error_kind, error_status, error_message, retry_after_ms, provider_timings`. Token columns become nullable. No v1 column is removed.
- `environment.md` §4 and new §6: `LLM_PROVIDER`, `GROQ_*` variables, the provider interface, adapter requirements and error handling. `ANTHROPIC_API_KEY` is removed.
- `tools.md` §1 and `evidence-and-report.md` §2: provider-neutral wording (Groq replaces the Claude `output_config` references).
- `packages/contracts/src/llm.ts`: `LlmCall`, `LLM_ERROR_KINDS`, `LLM_DEFAULTS` (+ tests).

## v1.8 amendments (2026-12-03): phase 2, follow-up investigation after resolution
**Reason:** S2 failed attribution in 4 of 6 eval runs. Its discriminator, the pool recovering when load drops, arrives minutes after the initial investigation ends (`docs/known-gaps.md`, "Evaluation design (S2)"). Index and evidence: `docs/proposals/contracts-v1.8.md`. The success criterion was pre-registered before this commit in `docs/runs/EVAL-phase2.md`. Only these changed relative to v1.7:
1. **Resolve enqueues a follow-up** (`detection.md` §4, `persistence.md` §2/§3): job key `incident:<id>:followup:<reopen_count>` in the resolve transaction. The follow-up never reads the earlier report. A stale one (the incident reopened first) ends `superseded_by_reopen` with no investigation. Implemented by session J.
2. **`investigations.trigger` += `followup`, `follows_investigation_id`** (`persistence.md` §1, `seams.ts` `InvestigationRow`). Migration `003_v1_8.sql` (CHECK: only a follow-up has a parent). The stores read the column. Setting it at claim time is session J's job.
3. **`deriveWindows(incident, investigationStart)`** (`detection.md` §6, `incident.ts`): the baseline length is anchored to `detected_at`. Initial investigations: under 1 s shorter. Follow-ups and late re-runs: the same baseline as the initial investigation. Every caller is updated in this commit.
4. **Scenario protocol** (`scenario-db-pool.md`):
   - drop until resolved (≤ 8 min, provisional until session M's measurement)
   - a rollback step
   - S2 gate: `resolved_under_fault` (a new `SignalSummary` field, `null` fails S2; the runner sets `null` until session J)
   - follow-ups graded separately
   - `pickConclusion`
5. **`IncidentSummary.latest_report.report_parsed`** (`seams.ts`; `docs/proposals/summary-report-parsed-flag.md`). Both stores set it in this commit. The UI change is session K's.
6. **`listInvestigations` is newest first** (`seams.ts`). The Pg store's `ORDER BY` is changed in this commit, and the memory store gains the `id DESC` tie-break.
7. **`log_volume` boundary wording** (`tools.md` §6; `docs/proposals/tools-log-volume-boundary.md`, option C): `sum` counts `(start − step_s, end]`. Docs only.

Not in v1.8: finer metric resolution. It waits on session M's measurement and its decision rule. If it passes, it becomes v1.9 with a fixture recapture.

## v1.7 amendments (2026-11-22): post-submission close-out bundle
**Reason:** every open gap that needed a frozen file, applied as one bundle so the close-out sessions G, H and I branch from one version. Index and evidence: `docs/proposals/contracts-v1.7.md`. Only these changed relative to v1.6:
1. **Reopen = new episode** (`detection.md` §4–§6, `persistence.md` §1/§2, `Incident`). Under v1.6 a reopen reused `incident:<id>:auto`, so it was never investigated. Now:
   - a reopen enqueues `incident:<id>:reopen:<reopen_count>`
   - `started_at`/`detected_at` move to the new episode
   - new `incidents.first_started_at` (`Incident.first_started_at`) is set on first open and never changes
   - migration `002_v1_7.sql` backfills it from `started_at`

   The detector's reopen behaviour is implemented by session G. Until then a reopen still enqueues nothing new.
2. **`log_volume` range = step** (`tools.md` §6): `[${step_s}s]` instead of `[1m]`, so a 120 s step no longer counts half the lines. Implemented by session H. The S1/S2 fixtures are unchanged (step 60 s).
3. **`reports.attempts`** (`persistence.md` §1, `evidence-and-report.md` §4): the validator result of every report round. The column and its default are added by migration 002. Writing and reading it is done by G (store) and H (`generateValidatedReport`).
4. **Trailing punctuation** (`quantities.ts`, `evidence-and-report.md` §3): `(version 1.0.1).` used to leave the token `1.0.1)`, which was flagged as a bare number. This affected 2 stored runs; real bare numbers like `threshold 1).` are still flagged (`docs/proposals/quantities-trailing-punctuation.md`).
5. **Summary length** (`report.ts`, `evidence-and-report.md` §2): the 600-char limit is unchanged.
   - The V0 message now states the measured length and how much to cut.
   - `ReportApi.summary` carries the limit as its JSON-schema `description`. It still passes `structuredOutputProblems`.
   - Evidence: S2 round-3 run 1 failed only on 605 chars, and no prompt or schema had told the model the limit (`docs/proposals/report-summary-length.md`).
6. **`<tool_data>` wording** (`tools.md` §1): the evidence id is carried in the output body's required `evidence_id`. This is a docs-only change that matches the code.
7. **DeepSeek specifics** (`environment.md` §4, §6): the open points are replaced by verified facts:
   - `/beta` path
   - forced strict `submit_report` tool for structured output
   - wire-schema stripping
   - error mapping
   - model id `deepseek-flash` confirmed
8. **Incident summary seam** (`seams.ts`): `IncidentSummary` and `InvestigationStore.listIncidentSummaries()`, which back `GET /api/incidents/summary` and fix the UI's N+1. Both stores throw `not implemented` until G (Postgres) and I (memory store + route) land.
9. **V3 checks timeline placeholders** (`evidence-and-report.md` §4): a timeline `{key}` must be bound by some observation's values. This is enforced in `apps/traceops/src/report/validator.ts` in the same commit. It changes the verdict of stored runs; see `docs/runs/EVAL.md`, "Re-validated under v1.7".

## v1.6 amendments (2026-11-20): refused metric calls do not count toward the 12
**Reason:** under v1.5 a `query_metric` call refused by the metric share still counted toward the 12, so the log reserve shrank by one for every refused call. In round-2 eval every run had at least one log call refused by the global budget, and in `docs/runs/s2-20261119T191005Z` 8 ok + 3 refused metric calls + 1 `log_volume` used all 12, so all three log calls were refused (`docs/runs/EVAL.md`). Proposal: `docs/proposals/tools-budget-refusals.md`. Only this changed relative to v1.5:
- `tools.md` §1 "Metric share of the budget": a refused call is still recorded as an evidence row but does not count toward the 12; ids stay contiguous, so an investigation can hold more than 12 rows.
- `packages/contracts/src/tools.ts`: comment on `LIMITS.logCallReserve` only. No schema, status or fixture change.

## v1.5 amendments (2026-11-19): tool-layer enforcement of the metric share and JSON-string input
**Reason:** the investigator prompt asks for at most 8 `query_metric` calls so 4 stay for log tools, but the model is untrusted and ignored it in both round-1 runs (10 and 12 metric calls; `docs/runs/s1-20261119T142737Z`, `s2-20261119T144936Z`), so log calls were refused with `budget_exhausted`. One call per run was also lost to JSON-string-encoded arguments (`invalid_input: expected object, received string`). Proposal: `docs/proposals/tools-budget-enforcement.md`. Only these changed relative to v1.4:
- `tools.md` §1: two bullets (metric share of the budget; JSON-string input decoded once).
- `packages/contracts/src/tools.ts`: `LIMITS.logCallReserve = 4` (+ test). No schema, status or fixture change; `budget_exhausted` already exists.

## v1.4 amendments (2026-11-19): S2 `CPU_ITER` 300000 → 400000
**Reason:** at 300000, S2 reached its intended state only while other load ran on the laptop. Run 1 was valid at load ~14.9; at load ~6–10 p95 peaked at 0.81 s and at ~3 at 0.08 s (ELU 0.887), so the latency alert never fired (two invalid runs, `docs/runs/s2-20261119T132445Z`, `…134241Z`). A calibration with no TraceOps app (`docs/proposals/s2-cpu-iter-retune.md`) found 400000 to be the smallest value with ELU ≥ 0.95, p95 ≥ 1.5 s sustained and 5xx < 0.05. Only these changed relative to v1.3:
- `scenario-db-pool.md` S2 heading: `CPU_ITER=400000`; Known-sensitivity note points to the calibration. The pool-lab measurement row keeps 300000 (what was measured).
- demo-service default `CPU_ITER` (`apps/demo-service/src/config.ts`) follows the contract. No `packages/contracts` source or fixture changes (the S2 fixtures were captured at 300000 and stay as historical captures).

## v1.3 amendments (2026-11-19): `error_ratio_5xx` is 0, not empty, without 5xx
**Reason:** with no 5xx series the old numerator was empty, so the whole ratio was empty, which counts as missing data. detection.md §3 says missing data never resolves an incident, and §4 resolves only when every rule is `ok`. So an `http-slo` incident could never resolve on a healthy service. This was seen in both live S1 runs: the error-ratio rule reported `empty` through the healthy baseline, and each run's incident stayed `open` until the database was edited (`docs/proposals/detection-error-ratio-empty.md`). Only these changed relative to v1.2:
- `packages/contracts/src/telemetry.ts` `METRIC_TEMPLATES.error_ratio_5xx`: the numerator becomes `(sum(rate(…5..…[1m])) or vector(0))`, and the denominator is unchanged. With traffic and no 5xx the result is `0`; with no traffic the denominator is empty, so the result is still empty and counts as missing data. Tests added.
- `tools.md` §3 and `detection.md` §3: one sentence each on the new behaviour.
- **Fixtures (unchanged):** `S1/` and `S2/prom-error_ratio_5xx.json` are raw responses to the *old* query, captured 2026-11-16 in the lab stack. They stay valid backend responses (schema tests pass), and no test depends on the points the new query would add. But they are **not** what the new query returns for those windows: it would add `0`-valued points at times with traffic and no 5xx. They are not recaptured, because the lab data is gone; a later recapture will replace them.

## v1.2 amendments (2026-11-19): DeepSeek provider
**Reason:** Wave 2 adds a DeepSeek adapter (session E). `environment.md` §6 requires a new provider to be a value in `LLM_PROVIDERS` with its env vars in the contract, and the app's provider switch is typed on `LlmProviderName`, so the adapter cannot be built without this change (`docs/proposals/llm-provider-deepseek.md`). Only these changed relative to v1.1. Everything else is identical.
- `packages/contracts/src/llm.ts`: `LLM_PROVIDERS = ['groq', 'deepseek']`; `LLM_DEFAULTS.deepseek = { model, baseUrl, timeoutMs }`. `LLM_DEFAULTS.provider` stays `groq`; DeepSeek is selected with `LLM_PROVIDER=deepseek`. `LlmCall.provider` accepts `deepseek` (+ tests).
- `environment.md` §4: `DEEPSEEK_API_KEY`, `DEEPSEEK_BASE_URL`, `DEEPSEEK_MODEL`, `DEEPSEEK_TIMEOUT_MS`. §6: DeepSeek specifics.
- The model id `deepseek-flash` comes from DeepSeek's docs and is **not yet live-verified** (VERIFY item 5).

## Change rule
v1 is frozen. A change is its own commit (markdown + package + tests, + recaptured fixtures if telemetry changed) with the reason, and only when implementation reveals a concrete problem. A build session that finds a contract wrong **stops and reports**; it never diverges silently.

## What is verified — by experiment, on this laptop
Evidence: `docs/research/spike-observability.md`, `docs/research/pool-lab.md`.
- Metric/label/log names and shapes as stored by `grafana/otel-lgtm:0.40.0`.
- `instrumentation-pg` pool gauges go stale under a leak → replaced by export-time gauges (S1 rerun: pending up to 62).
- Gauge staleness after restart → `last_over_time(...[15s])` required.
- S1 and S2 signal profiles and the discriminators between them.
- Report and tool schemas pass an **offline** check against the documented structured-output limits.

## ⚠ NOT verified — open VERIFY items (do not treat as verified)
1. ~~Live structured-output call.~~ **Resolved in v1.1:** `ReportApi` (strict) and all four tool schemas were accepted live by Groq `openai/gpt-oss-20b` (2026-11-17). Not verified for any other provider.
2. **S2 stability on the recording day.** S2 runs at CPU saturation; screen recording or other load will shift it. `CPU_ITER` may need retuning; rely on the validity gate.
3. **Detector behaviour in S2.** Only the latency rule is expected to fire (5xx ≈ 0). Not yet exercised by a detector implementation.
4. **Redaction patterns** (tokens, emails, connection strings) are specified but have no test corpus; the demo app emits none, so the fixtures cannot exercise them.

5. **DeepSeek (v1.2).** Default model id `deepseek-flash`, the strictest structured-output mode, error-code mapping, and whether `ReportApi` and the four tool schemas are accepted live. All to be verified by session E's live smoke test.

## ⚠ Untested assumptions
- **S2 fixture baseline is contaminated.** `fixtures/S2/` was captured 27 s after the S1 run ended on the same `service_name`. Its window `start..deploy_at` (18:31:06–18:32:37Z) carries S1 values through `rate(...[1m])` and the 5-min gauge lookback. **Use S2 signals only from `deploy_at + 60 s`.** Documented in `fixtures/S2/manifest.json` (`notes`). A clean S2 recapture (after a ≥ 5 min cool-down) would replace it.
- The model will write quantities as `{key}` placeholders and the one-round repair loop will converge — untested until real reports exist.
- Backend ingestion lag at the end of the incident window (a few seconds) — not measured.
- All lab numbers come from runs without screen recording.
- The pool lab (`spike/pool-lab/`) is throwaway verification code, not the demo-service implementation.
