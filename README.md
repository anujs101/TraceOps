# TraceOps

[![CI](https://github.com/anujs101/TraceOps/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/anujs101/TraceOps/actions/workflows/ci.yml)

**An AI incident investigator that has to prove what it says.** TraceOps watches a service's metrics (Prometheus) and logs (Loki). When a symptom rule fires, it opens an incident and an LLM investigates it with four fixed query tools. The model's report must bind every claim and every number to telemetry our code actually queried. A deterministic validator then decides whether the report is **validated**, meaning every number and claim is bound to evidence. It does not decide whether the cause is right; ground-truth grading does that. Reports that fail are stored and shown as **Unvalidated**, never silently fixed.

**The test it is built around: cause vs. effect.** Two staged incidents look the same from the alert: p95 latency goes over 1 s and the database connection pool is full.
- **S1, connection leak:** a deploy forgets to release connections. The pool is the cause.
- **S2, CPU burn:** a deploy starves the Node event loop. The pool fills up only as a side effect, because requests hold connections while they wait for the CPU.

A good investigator says `db_pool_exhaustion` for S1 and `cpu_saturation` for S2, even though both show a full pool. Today TraceOps passes S1 and does not yet pass S2. The numbers are under [Results](#results).

**Headline result, across phases.** Two engineering fixes were not the bottleneck:
- **Finer resolution:** measured, and no lead exists. At 1 s export, event-loop utilisation leads the pool by 0–1 intervals ([`MEASURE.md`](docs/runs/MEASURE.md)).
- **A follow-up investigation after recovery:** 0/5 S2 follow-ups put `cpu_saturation` on top ([`EVAL-phase2.md`](docs/runs/EVAL-phase2.md)).

The bottleneck is the model's evidence selection. 2/5 S2 follow-ups never queried any event-loop metric, and a third queried only event-loop delay. So 3/5 never looked at event-loop utilisation, the signal that separates S1 from S2.

Validated means every number and claim is bound to telemetry TraceOps actually queried — it does not mean the cause is right. That's why runs are also graded against ground truth: in Phase 2, 8 S2 reports validated with the decoy (`db_pool_exhaustion`) on top and were graded misattributed.

![Investigation page: a validated S1 report, every number linked to evidence](docs/assets/phase1-02-investigation.png)
<sub>A validated S1 report (`s1-20261119T203158Z`, round 3; still validated under contracts v1.7). Every highlighted number opens the query and raw result behind it.</sub>

## Architecture

```mermaid
flowchart LR
  subgraph demo["demo shop (breaks on purpose)"]
    DS["demo-service<br/>Express + Postgres"]
  end
  subgraph obs["grafana/otel-lgtm"]
    PROM[("Prometheus")]
    LOKI[("Loki")]
  end
  DS -- "OTel (OTLP :4318)" --> PROM
  DS -- "OTel logs" --> LOKI

  subgraph app["TraceOps (Node 24)"]
    DET["detector<br/>2 symptom rules, no LLM"]
    Q[("Postgres<br/>incidents + job queue")]
    INV["worker / investigator"]
    TOOLS["4 tools<br/>query_metric · search_logs<br/>log_patterns · log_volume"]
    LLM["LLM provider<br/>DeepSeek or Groq"]
    VAL["validator V0–V8<br/>+ one repair round"]
    DB[("Postgres<br/>evidence · reports · llm_calls")]
    API["read API :4000"]
  end
  UI["web UI :5173"]

  PROM --> DET
  DET -- "incident + job, one transaction" --> Q
  Q -- "claim (SKIP LOCKED, lease)" --> INV
  INV <--> TOOLS
  TOOLS -- "fixed PromQL / LogQL templates" --> PROM
  TOOLS --> LOKI
  INV <--> LLM
  INV --> VAL
  VAL --> DB
  TOOLS -- "evidence rows ev_N" --> DB
  DB --> API --> UI
```

TraceOps never touches the demo service's code or database. The two share only telemetry.

## How it works

1. **Detection is deterministic.** Every 15 s the detector checks p95 latency > 1 s and 5xx ratio > 5%. After two consecutive breaches it opens an incident and enqueues an investigation in the same transaction. The incident records symptoms only, never a suspected cause.
2. **Four fixed tools.** The model cannot write PromQL or LogQL. It picks a tool and a window, and our code runs a fixed template:

   | tool | what it returns |
   |---|---|
   | `query_metric` | one of a fixed set of metrics (latency, error ratio, pool used/idle/pending, event-loop delay and utilisation, …): series and stats |
   | `search_logs` | matching log lines (redacted), filtered by severity or text |
   | `log_patterns` | the top message patterns, with counts |
   | `log_volume` | log line counts over time |

   An investigation is capped at 12 tool calls (at most 8 of them metric calls) and 3 minutes.
3. **Evidence rows.** Every tool call is stored as `ev_1`, `ev_2`, … with the exact query, window, result and computed stats. The model only ever sees that result.
4. **`{key}` placeholders.** In a separate structured request, the model writes the report: observations, ranked hypotheses, a timeline and recommendations. It may not type a number. It writes `{pool_used_max}` and binds that key to a value in a cited evidence row.
5. **Validator V0–V8** (`apps/traceops/src/report/validator.ts`, spec in [`evidence-and-report.md`](docs/contracts/evidence-and-report.md) §4):

   | rule | checks |
   |---|---|
   | V0 | the report matches the schema (summary ≤ 600 chars) |
   | V1 | every cited evidence row exists and returned `ok` |
   | V2 | every bound value equals the value in that evidence row |
   | V3 | no bare numbers; every `{key}` is bound and used, timeline keys included |
   | V4 | hypotheses cite observations that exist |
   | V5 | a `high` confidence hypothesis needs both Prometheus and Loki evidence |
   | V6 | timeline events fall inside a queried window and cite evidence |
   | V7 | status and hypotheses agree |
   | V8 | recommendations point at real hypotheses |

6. **One repair round.** If any rule fails, the model gets the violations back once. Every round's validator result is stored (`reports.attempts`). A report that still fails is stored as **unvalidated** and shown that way. Nothing in the pipeline edits a report to make it pass.

## Quickstart

You need Docker and Node 24. Everything runs on one machine: the backends in Docker, and demo-service, the load generator and TraceOps as host Node processes. Ports: Grafana 3000, Loki 3100, OTLP 4318, Prometheus 9090, Postgres 5432, demo-service 8080, TraceOps API 4000, UI 5173.

**1. Configure.** Run `cp .env.example .env` and fill in your values. `.env` is gitignored, so never commit it. Variables (names only, from [`.env.example`](.env.example)):

| group | variables |
|---|---|
| LLM | `LLM_PROVIDER` (`groq` or `deepseek`), `DEEPSEEK_API_KEY`, `DEEPSEEK_BASE_URL`, `DEEPSEEK_MODEL`, `DEEPSEEK_TIMEOUT_MS`, `GROQ_API_KEY`, `GROQ_BASE_URL`, `GROQ_MODEL`, `GROQ_TIMEOUT_MS`, `GROQ_REASONING_EFFORT` |
| TraceOps | `TRACEOPS_DATABASE_URL`, `PROMETHEUS_URL`, `LOKI_URL` |
| demo-service | `DATABASE_URL`, `FAULT`, `SERVICE_VERSION` |

Only the API key for the provider you pick is required. The defaults in `.env.example` match the compose stack.

**2. Start the stack and install.**
```bash
docker compose -f infra/compose.yml up -d     # otel-lgtm (Prometheus, Loki, Grafana) + Postgres
# otel-lgtm needs ~2 min from a cold start; wait until both say ready:
curl -s localhost:9090/-/ready; curl -s localhost:3100/ready
npm ci
```

**3. Start TraceOps and the UI** (two terminals):
```bash
LLM_PROVIDER=deepseek npm run start:env -w @traceops/app   # migrations, detector, worker, API on :4000
npm run dev -w @traceops/web                               # UI on http://localhost:5173
```
`start:env` reads `.env`, and a variable set in the shell overrides it. `curl -s localhost:4000/api/health` should return `{"status":"ok"}`.

**4. Run scenario S1** (third terminal, about 14 min, spends about 64k LLM tokens):
```bash
npm run scenario -w @traceops/demo-service -- S1
```
The runner builds and starts demo-service and does the rest:
1. 7 min of healthy 1.0.0 traffic at 30 req/s
2. a "deploy" of 1.0.1 with `FAULT=pool_leak`
3. load until the latency alert holds, plus 3 min
4. 60 s at 6 req/s

It ends by printing the validity gate. Meanwhile the detector opens an incident, and about 35 s after detection the report shows up in the UI. Use `S2` for the CPU-burn scenario. Wait at least 5 min between runs so the next baseline is clean.

**Tests** (no LLM, no observability stack; the DB tests need the compose Postgres and **skip without it**, and CI treats a skip as a failure):
```bash
docker compose -f infra/compose.yml up -d postgres
npm run typecheck
TRACEOPS_DATABASE_URL=postgres://traceops:traceops@localhost:5432/traceops npm test
```
CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs the same steps on Node 24 against a `postgres:18.6` service, and fails if any test is skipped.

## Results

**Across phases.** S2 stayed at 0 correct in every round, through every change:

| what changed | S2 result | record |
|---|---|---|
| prompt and validator rounds (round 2, round 3) | 0/3 and 0/3 official; 1/3 each with `cpu_saturation` on top | [`EVAL.md`](docs/runs/EVAL.md), [`EVAL-round3.md`](docs/runs/EVAL-round3.md) |
| finer export resolution (phase 2, measured, no LLM) | no usable lead: 0–1 interval at 1 s | [`MEASURE.md`](docs/runs/MEASURE.md) |
| follow-up investigation after recovery (phase 2) | 0/5 follow-ups with `cpu_saturation` on top | [`EVAL-phase2.md`](docs/runs/EVAL-phase2.md) |

Neither engineering fix was the bottleneck. The model's evidence selection is: 3/5 S2 follow-ups never looked at event-loop utilisation (2 queried no event-loop metric, and 1 queried only delay). Validation and correctness are separate measurements: 8 phase 2 S2 reports **validated** with the decoy on top and were graded **misattributed**.

All numbers are from live runs on one laptop: the demo service, its load, the observability stack and TraceOps, with DeepSeek `deepseek-flash` as the model. Each run is first checked by a **validity gate** (`scenarioValid`: did the fault really happen?). A run counts as correct only if its report **validated** and its top hypothesis matches ground truth (`gradeRun`, [`grading.ts`](packages/contracts/src/grading.ts)). There is no LLM judge. Raw run records are in [`docs/runs/`](docs/runs/).

**Contracts v1.7 tightened the validator after these runs.** Since v1.7, V3 also checks `{key}`s in timeline events. Re-running every stored report through the current validator (read-only, no LLM) flipped two S1 runs from *validated* to *unvalidated*:
- **`s1-20261119T104115Z`, the run shown as "Validated" in the Nov 20 submission video.** Its timeline cites `{pool_used_early}` and `{pool_used_mid}`, which no observation binds.
- **`s1-20261119T174053Z`** (round 2, run 1): its timeline cites the unbound `{lat_jump}` and `{err_jump}`.

No run flipped the other way. Full table: [`docs/runs/EVAL.md`, "Re-validated under v1.7"](docs/runs/EVAL.md#re-validated-under-v17-2026-11-22).

| round | code | S1 (correct / valid runs) at run time → under v1.7 | S2 at run time → under v1.7 |
|---|---|---|---|
| round 2 | `fa37124` (contracts v1.5) | 2/3 → **1/3** | 0/3 → **0/3** |
| round 3 | `30046b2` (contracts v1.6) | 3/3 → **3/3** | 0/3 → **0/3** |

<details>
<summary>Per-run tables (round 2 and round 3)</summary>

**Round 2** ([`EVAL.md`](docs/runs/EVAL.md)):

| run | scenario | top hypothesis | validation at run time | under v1.7 | grade (v1.7) | if it had validated |
|---|---|---|---|---|---|---|
| `s1-20261119T174053Z` | S1 | db_pool_exhaustion, high | passed | **failed (2×V3)** | invalid | correct |
| `s1-20261119T175525Z` | S1 | db_pool_exhaustion, high | passed | passed | **correct** | correct |
| `s1-20261119T181515Z` | S1 | db_pool_exhaustion, high | failed (22×V3) | failed (21×V3) | invalid | correct |
| `s2-20261119T183517Z` | S2 | db_pool_exhaustion, high | failed (19×V3) | failed (18×V3) | invalid | misattributed |
| `s2-20261119T185248Z` | S2 | db_pool_exhaustion, high | failed (24×V3, 1×V5) | failed (24×V3, 1×V5) | invalid | misattributed |
| `s2-20261119T191005Z` | S2 | **cpu_saturation**, high | failed (17×V3) | failed (17×V3) | invalid | correct |

**Round 3** ([`EVAL-round3.md`](docs/runs/EVAL-round3.md)):

| run | scenario | top hypothesis | validation at run time | under v1.7 | grade (v1.7) | if it had validated |
|---|---|---|---|---|---|---|
| `s1-20261119T195710Z` | S1 | db_pool_exhaustion, high | passed | passed | **correct** | correct |
| `s1-20261119T201212Z` | S1 | db_pool_exhaustion, high | passed | passed | **correct** | correct |
| `s1-20261119T203158Z` | S1 | db_pool_exhaustion, high | passed | passed | **correct** | correct |
| `s2-20261119T205146Z` | S2 | **cpu_saturation**, high | failed (1×V0: summary 605/600 chars) | failed (1×V0) | invalid | correct |
| `s2-20261119T210903Z` | S2 | db_pool_exhaustion, medium | failed (5×V3) | failed (5×V3) | invalid | misattributed |
| `s2-20261119T212636Z` | S2 | db_pool_exhaustion, high | failed (1×V1, 15×V3) | failed (1×V1, 15×V3) | invalid | misattributed |

All 12 runs passed the validity gate. Detection to report took 30–35 s, with 50–66k tokens per run and 0 LLM errors.
</details>

**Why S2 fails.** In each round, one S2 run put the right cause on top and still did not validate: round 2's `s2-20261119T191005Z` (`cpu_saturation`, 17 bare numbers) and round 3's `s2-20261119T205146Z` (`cpu_saturation`, summary 5 characters over the limit). The other four S2 runs blamed the decoy, the pool. Two structural reasons ([known gaps](docs/known-gaps.md#evaluation-design-s2)):
- **The onsets tie, and the model sees them coarser still.** The investigator's `query_metric` returns 15 s steps (`METRIC_STEP_S`), and every p95 (latency, pool wait, query duration) goes through `rate(...[1m])`, so the model never sees the 5 s export. The raw 5 s data ties too: pool used, pool pending, event-loop delay and event-loop utilisation leave baseline in the same 5 s step. Finer export may not help either. Event-loop utilisation is measured on the starved event loop itself, which also runs the export timer, so the true lead of CPU over the pool may be under a second. "What moved first" cannot separate cause from effect. Only utilisation vs. queueing can. Phase 2 measured this directly; see below.
- **The distinguishing signal arrives too late.** The scenario's discriminator is that S2's pool *recovers when load drops*. The load drop comes ≥ 3 min after detection, but the investigation finishes about 35 s after detection, so the investigator can never see it.

**Phase 2 measurement (session M, no LLM, 2026-12-03).** 8 live runs: S2 at 5 s and 1 s export, and S1 at 1 s. Finer resolution was measured and dropped. S2's fault is on from process start, so all signals saturate in the first sample: event-loop utilisation leads `pool_used` by 0–1 intervals at 1 s, and the pre-registered rule needed ≥ 2 intervals in ≥ 4/5 runs. Drop→resolve took 104–120 s in 5 of 6 S2 runs, well inside the 8 min cap. S1 never resolved, as expected. Full tables and the decision rule: [`docs/runs/MEASURE.md`](docs/runs/MEASURE.md).

**Phase 2 eval: the follow-up investigation (2026-12-04): FAIL.** Phase 2 adds a second investigation after the incident resolves, so the model can see the recovery. The eval was pre-registered ([`EVAL-phase2.md`](docs/runs/EVAL-phase2.md)) and ran 5 S1 + 5 S2 runs on `a7461bb` with DeepSeek: 10/10 valid, each with an initial and a follow-up report.

| | S2: `cpu_saturation` on top | S1 official pass | reports validated |
|---|---|---|---|
| initial reports | 0/5 | 2/5 (5/5 if validated) | 7/10 |
| follow-up reports | **0/5** (needed ≥ 4/5) | 5/5 | 9/10 |

- **Failed:**
  - **Criterion 1 (S2 attribution):** every S2 follow-up still blamed the pool.
  - **Criterion 2 (S1 initial reports ≥ 4/5):** three S1 initial reports failed validation (V3, V3, V6). The initial path is unchanged from phase 1, so this is the old validation problem, but the gate is applied as written.
- **Passed:**
  - **The guard against "it recovered, so it was CPU":** 0/5 S1 follow-ups made that shortcut.
  - **Criterion 3:** the follow-ups validate more often than the initial reports.
- **Why the follow-up doesn't help:**
  - **Pool and CPU recover together.** After the load drop, the pool unblocks and the event loop leaves saturation within the same 0–10 s, so the recovery is consistent with the pool story too. The follow-ups say so ("everything recovered together …").
  - **The model often skips the CPU signal.** 2/5 S2 follow-ups never queried an event-loop metric at all, and a third queried only `eventloop_delay_p99`, so 3/5 never saw event-loop utilisation.
- **Validated is not correct.** 4/5 S2 initial reports and 4/5 S2 follow-ups validated with `db_pool_exhaustion` on top, so 8 reports were graded misattributed. The validator checks that every number is bound to evidence. It does not check the cause.

Per the pre-registration, nothing is tuned in response within phase 2.

**What the UI shows.** The UI shows each report's validation **as stored at run time**. The incident list below (taken before the close-out run) therefore counts 6/17 validated, including the two runs that fail under v1.7. The v1.7 re-validation lives in `docs/runs/EVAL.md` and was not written back to the database.

![Incident list: 17 stored runs with their run-time validation](docs/assets/phase1-01-incident-list.png)

**Close-out run under v1.7 (2026-12-03).** One live S1 run verified the Quickstart above on the current code: [`docs/runs/s1-20261203T051204Z`](docs/runs/s1-20261203T051204Z/).
- The run was valid and graded **correct**: `db_pool_exhaustion`, high confidence, **validated**.
- Round 0 failed V3 with two bare numbers in a timeline event. The repair round fixed both, and round 1 passed with 0 violations.
- The summary is 545 chars: under the 600 limit, above the ~450 target.
- Detection to report: 37.2 s. 16 evidence rows, 8 LLM calls, 0 errors, 56,372 input + 7,307 output tokens.
- It is the first real run with a two-round `attempts` history, so the first time the UI's "repair fixed" line has shown on real data. One run is a smoke test, not an evaluation round.

![A live S1 report validated after one repair round](docs/assets/phase1-03-repair-fixed.png)

## How it was built

TraceOps was built with Claude Code over a few days. Most of the code was written by parallel agent sessions, and the process was designed so their work could be trusted:
- **Contracts first.** Seven frozen contract docs ([`docs/contracts/`](docs/contracts/README.md)), plus an executable twin (`@traceops/contracts`: zod schemas, query templates, grading, and real Prometheus/Loki fixtures captured from lab runs). Sessions depend only on the contracts, never on each other's code. A wrong contract gets a proposal ([`docs/proposals/`](docs/proposals/)) and a versioned amendment, never a silent divergence.
- **Parallel worktree sessions.** One brief per session ([`docs/specs/`](docs/specs/)), each in its own git worktree and branch.
- **Ownership enforced by a hook.** A `PreToolUse` hook blocks any write outside the paths a branch owns ([`docs/OWNERSHIP.md`](docs/OWNERSHIP.md)), and any write to the frozen contracts or `.env`.
- **Independent review before every merge**: a read-only `contract-guardian` subagent and `/code-review` in a fresh context. "Done" means test output was shown.
- **A steering log** of every human correction ([`docs/build-log.md`](docs/build-log.md), per-session logs in [`docs/build-log/`](docs/build-log/)) and per-session handoffs ([`docs/handoff/`](docs/handoff/)).
- The original design doc: [`docs/TraceOps-design.md`](docs/TraceOps-design.md).

## Known gaps and roadmap

Everything known to be missing or wrong is in [`docs/known-gaps.md`](docs/known-gaps.md), each item with its status.

- **Phase 2 (done, measured): FAIL on S2.**
  - Finer onset resolution was [measured and dropped](docs/runs/MEASURE.md): 0–1 interval lead at 1 s.
  - The follow-up investigation after recovery was built and evaluated ([`EVAL-phase2.md`](docs/runs/EVAL-phase2.md)): 0/5 S2 follow-ups chose `cpu_saturation`. CPU and pool recover together after the load drop, and 3/5 follow-ups never looked at event-loop utilisation.
- **Next: code-enforced resource coverage.** Before the model may report, the code requires that each saturable resource's utilisation (e.g. event-loop utilisation next to the pool) has been queried. This is a gate in the tool loop, not a prompt hint. It will be pre-registered with fixed success criteria before any build, as phase 2 was. Not started.
- **Then: scenario breadth.** Four more scenarios (slow dependency, bad-config errors, a legitimate traffic spike, a memory leak), each with its own decoy, to test whether the investigator generalises beyond the DB pool: [`docs/proposals/phase3-scenario-breadth.md`](docs/proposals/phase3-scenario-breadth.md) (proposed, contracts v1.9).
- **Later:** a traces tool (a fifth tool; the existing four stay unchanged), multi-agent investigation, and similar-incident retrieval (validated, human-confirmed reports only; matches are leads, never evidence).

## License

[MIT](LICENSE)
