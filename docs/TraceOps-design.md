# TraceOps: What We're Building and How

Nov 19, 2026 · @nits

## What TraceOps is

TraceOps watches a service's metrics and logs. When something breaks, it automatically investigates and writes a root-cause report in which every claim and every number is tied to real telemetry it queried. If the report can't prove a claim, it isn't shown as validated.

**The problem.** When an alert fires, an on-call engineer spends the first 15–30 minutes clicking through dashboards and log searches to work out *why*. LLMs can speed that up, but they invent numbers and confuse cause with effect. TraceOps does the investigation but treats the LLM as untrusted:

- the model can only call four fixed tools;
- our code, not the model, computes every value;
- a deterministic validator rejects any claim not backed by stored evidence.

**What it proves.** Two staged incidents look identical from the alert:

- **S1, a connection leak:** a deploy forgets to release database connections.
- **S2, CPU starvation:** a CPU-heavy deploy starves the event loop. As a side effect, the connection pool also fills up.

A good investigator calls S1 a pool problem and S2 a CPU problem, even though both show a full pool. That cause-versus-effect distinction is the core test.

**Why now.** It's the project for the Vizuara hiring task Q5, "Your best session with AI agents". The submission is a screen recording with a webcam bubble. It's due **Friday 20 November 2026, 11:59 PM IST**, so about a day and a half is left from today.

## How it works end to end

An incident goes from a bad deploy to a validated report in eight steps, and only steps 5 and 6 involve an LLM. Here is S1, the connection leak.

1. **Baseline.** demo-service (a small Express + Postgres shop API) runs version 1.0.0 at 30 requests per second. Its telemetry flows over OpenTelemetry into Prometheus (metrics) and Loki (logs).
2. **Bad deploy.** We restart it as version 1.0.1 with `FAULT=pool_leak`. Now `POST /orders` with insufficient stock returns 409 but never releases its database connection.
3. **Symptoms.** Within a minute, the 10-connection pool is fully used and stays full. Requests queue (up to 62 pending), time out after 2 s, and return HTTP 500. p95 latency rises to about 2.4 s.
4. **Detection, with no LLM.** Every 15 s the detector checks two symptom rules: p95 latency > 1 s, and 5xx ratio > 5%. After two consecutive breaches it opens an incident and enqueues an investigation job in the same database transaction. The incident records symptoms only, never a suspected cause.
5. **Investigation.** A worker claims the job and runs the investigator. The model (Groq `gpt-oss-20b`) gets the incident and four tools: `query_metric`, `search_logs`, `log_patterns` and `log_volume`. It picks which metrics and logs to look at, for the incident window and a baseline window. It's capped at 12 tool calls and 3 minutes.
6. **Evidence.** Each tool call runs a fixed PromQL or LogQL template in our code. It's stored as an evidence row (`ev_1`, `ev_2`, ...) with the exact query, window, result and computed stats. The model sees only that result.
7. **Report and validation.** In a separate request, the model writes a structured report: observations, ranked hypotheses, a timeline and recommendations. Every number is a `{key}` placeholder bound to an evidence value. Validator rules V0–V8 check each claim. If any fail, the model gets exactly one repair round. A report that still fails is stored as **unvalidated**, never silently fixed.
8. **UI.** The engineer sees the report. Every number and evidence chip opens the query and raw result behind it.

For S1, the expected top hypothesis is `db_pool_exhaustion`. It's supported by Prometheus evidence (pool used = max and stays there after load drops, event loop idle, queries fast) and Loki evidence (`timeout exceeded when trying to connect` errors). For S2, the same alert must lead to `cpu_saturation`: the event loop is at 100%, queries are slow, and the pool recovers when load drops.

## Architecture

TraceOps is two systems on one laptop: a demo shop that breaks on purpose, and the investigator that watches it. They share only telemetry; TraceOps never touches the demo service's code or database.

&#91;embedded content: TraceOps architecture · 10 components\]

The investigator worker claims jobs from Postgres and writes evidence, reports and `llm_calls` back. It sends Groq two kinds of request, never combined: `chat` for tool calling, then `structured` for the report.

| Layer | Choice | Why |
| --- | --- | --- |
| Language | TypeScript on Node 24, npm workspaces | one language end to end; contracts imported, never copied |
| Telemetry | OpenTelemetry Node SDK, preloaded as CommonJS | industry standard; ESM loading silently disables it (spike finding) |
| Backends | `grafana/otel-lgtm:0.40.0` | Prometheus + Loki + Grafana in one container |
| Database | PostgreSQL, two databases | app data, plus TraceOps state and the job queue, without Redis |
| Queue | Postgres `SKIP LOCKED` with leases | safe concurrent workers, crash recovery, no extra service |
| LLM | Groq `openai/gpt-oss-20b` via groq-sdk, behind a provider interface | fast, strict JSON-schema mode verified live; swappable |
| Validation | zod schemas + deterministic validator | the model is untrusted; our code decides what counts as proven |
| Tests | Vitest | already used by 206 tests |

## The contracts

Seven frozen contract files define every boundary between components, so each part can be built by a separate agent session without waiting for the others. They live in `docs/contracts/`. Their executable twin is the `@traceops/contracts` package: zod schemas, query templates, grading rules, and real S1/S2 fixtures captured from lab runs (110 tests).

| Contract | Defines | Who produces → who consumes |
| --- | --- | --- |
| `environment.md` | ports, containers, env vars, workspaces, LLM provider rules, fixture rules | everyone |
| `telemetry.md` | metric names, log fields, required logging, OTel bootstrap rules | demo-service → detector, tools |
| `scenario-db-pool.md` | S1 and S2 definitions, load profile, validity gate, grading | demo-service + evaluation → everyone |
| `detection.md` | symptom rules, rule state machine, incident record, investigation windows | detector → worker |
| `tools.md` | the four tool schemas, PromQL/LogQL templates, log allowlist, stats keys | tools → investigator |
| `evidence-and-report.md` | evidence row, report shape, numeric grounding, validator V0–V8 | investigator → validator, UI |
| `persistence.md` | tables, `llm_calls`, job queue SQL, state machines | TraceOps internals |

**Why contracts first.** Agents fail most often at the seams between parts: two sessions guess differently about a metric name or a JSON shape. Freezing the seams up front turns that integration risk into a checklist. The rule for builders is simple: depend only on the contracts, never on another session's code. If a contract is wrong, stop and report it; never diverge silently.

**Why real fixtures.** The fixtures are raw Prometheus and Loki responses from real runs. They let the tool adapters and the investigator be built and tested before the demo-service exists. Hand-written mocks are banned, because they encode guesses.

## What's already done

The preparation phase is finished: everything risky has been tested by experiment, the boundaries are frozen, and the LLM layer works live. 206 tests pass (110 contracts + 96 TraceOps). No application code exists yet.

| Commit | Branch | What it delivered |
| --- | --- | --- |
| `609ca08` | `design/contracts-v1.1` (current) | Contracts v1.1: provider-neutral `llm_calls` logging and LLM config |
| `ae68b29` | `feat/llm-groq` | handover note |
| `155318e` | `feat/llm-groq` | LLM layer: provider interface, Groq adapter, tool loop, retry, validator V0–V8, one-round repair |
| `05cad4a` | `design/contracts` | Contracts v1 frozen: 7 docs, zod package, real S1/S2 fixtures |
| `fb23d66` | `spike/observability` | spike proving OTel → otel-lgtm → Prometheus/Loki names and labels |

**What the spikes found** (each would have broken the build if guessed):

- With ESM, OTel silently instruments nothing. The SDK must be preloaded as CommonJS.
- The Postgres library's pool gauges freeze during a leak. They're replaced by our own gauges read at every export.
- After a restart, Prometheus shows the dead instance's gauges for 5 minutes. Every gauge query is wrapped in `last_over_time(...[15s])`.
- S2 was originally expected to leave the pool healthy. Measured, CPU starvation fills the pool too. S2 was redesigned as a cause-versus-effect test.
- Groq accepts all four tool schemas and the report schema in strict mode. It still occasionally returns `tool_use_failed`, which is now a retryable error.

**Still on the laptop:** the lab containers `spike-lgtm-1` and `spike-postgres-1` may be running. They use the same ports as the real stack, so stop them before Wave 0.

## Scope by phase

The deadline delivers Tier 1: one investigator that correctly diagnoses S1 live, end to end. Everything else waits until Tier 1 is proven and measured.

### Tier 1: MVP, by 20 November

**Must have** (the video doesn't work without it):

- `infra/compose.yml` with otel-lgtm and Postgres (databases `demo` and `traceops`).
- demo-service, emitting telemetry exactly as `telemetry.md` specifies, with the `pool_leak` fault. Plus a load generator.
- Tool adapters for the four tools, tested against the fixtures.
- Detector with the two symptom rules, incidents, and the Postgres job queue.
- Worker running the investigator: the existing tool loop and validated report stage, writing evidence, reports and `llm_calls`.
- A minimal web UI: incident list, investigation page, report with clickable evidence chips, validation status.
- One live S1 run end to end, with its results stored as the recording fallback.

**Stretch** (only if the must-haves land by midday on 20 November):

- S2 (`cpu_burn`) as a second live scenario.
- The evaluation harness: N = 5 graded runs per scenario, with a raw results table.
- A manual re-investigate button.

### Tier 2: after the submission

- **Multi-agent investigation**, for example separate metric and log agents with a coordinator.
- **Similar-incident retrieval** ("have we seen this before?"). Only validated reports with a human-confirmed cause are indexed, and matches are leads, never evidence. Proven with a leave-one-out comparison. Needs contracts v1.2.
- A traces tool, added as a fifth tool without changing the existing four.
- A second LLM provider (for example DeepSeek), which is just a new adapter directory.
- More scenarios beyond database pool problems.

### Later: production concerns

- Retention and access control for evidence (it holds redacted log text).
- Containerising TraceOps and demo-service, and running against real services.

### Explicitly out of scope

- Letting the model write raw PromQL or LogQL, read code, run shell commands or make any writes.
- Using an LLM in detection. Detection stays deterministic.
- An LLM judge for grading. Grading is deterministic against ground truth.

## How we're building it with Claude Code

The build runs in three waves: a short serial setup, four parallel Claude Code sessions (each in its own git worktree and branch), then a serial integration. The contracts and fixtures make the parallel wave safe.

### Wave 0: setup, in the main session (about 1 hour)

1. Stop the lab containers. Create `main` from `design/contracts-v1.1`.
2. Switch to npm workspaces (`packages/contracts`, `apps/demo-service`, `apps/traceops`, `apps/web`), replacing the `file:` link.
3. Write a project `CLAUDE.md` with test commands and the rules below.
4. Write `docs/OWNERSHIP.md`, mapping each directory to its owner session.
5. Commit. Every parallel session branches from this commit.

### Wave 1: four parallel sessions

| Session | Owns (may edit) | Builds | Tested against |
| --- | --- | --- | --- |
| A: demo/infra | `infra/`, `apps/demo-service/` | compose file, demo-service, OTel preload, faults, load generator | live stack: S1 validity gate passes |
| B: tools | `apps/traceops/src/tools/` | Prometheus/Loki adapters for the four tools, redaction, stats | S1/S2 fixtures |
| C: detector + queue | `apps/traceops/src/detector/`, `src/queue/`, `src/db/` | rule engine, incidents, job queue, migrations including `llm_calls` | local Postgres, detection fixtures |
| D: investigator + UI | `apps/traceops/src/investigator/`, `apps/web/` | investigation pipeline on the existing LLM layer, the web UI | fixture evidence; a stored report |

### Wave 2: integration, in the main session

1. Run `/code-review` on each branch before merging it.
2. Merge in dependency order: C, B, A, D. Fix the seams.
3. Run S1 live end to end. Save the report, evidence and `llm_calls` rows as the recording fallback.
4. Stretch: S2 and the evaluation harness.

### How conflicts are prevented

- **Frozen contracts.** No session edits `packages/contracts` or `docs/contracts`. A session that finds a contract wrong writes a proposal and stops. The main session decides.
- **Directory ownership.** A session edits only the directories it owns. Shared root files (`package.json`, the lockfile, `CLAUDE.md`) belong to the main session. A session adds dependencies only to its own workspace's `package.json`, and the lockfile is regenerated at merge.
- **Separate worktrees.** Each session works on its own branch in its own folder, so no two sessions write the same files at the same time.
- **No shared code between sessions.** Sessions meet only through `@traceops/contracts` types and the fixtures. That's why B and D don't wait for A.

### How results are verified

- Plan mode for each session's first step. You read the plan and correct it before any code is written.
- "Done" means the tests and typecheck pass, with the output shown. A claim without output doesn't count.
- An independent `/code-review` runs before each merge.
- The final proof is a live S1 run that reaches a validated `db_pool_exhaustion` report.

### What you do as the operator

- Keep a steering log in `docs/build-log.md`: one line per correction, with the time, what the agent did, what you changed, and why. This becomes the "what went wrong" part of the video.
- Record numbers as you go: sessions, wall-clock time per wave, commits, tests, tokens and cost, and the S1 time from detection to report.
- Note what actually slowed you down. That's your answer to the 20× question.

## Claude Code toolkit for this build

Set up a small, enforced toolkit in Wave 0 (about 30 minutes): specs tell each session what to build, hooks enforce the ownership rules, and commands and subagents remove the repeated work. Build only what you'll use at least three times. A toolkit nobody uses is a wasted hour you don't have.

### What to set up

| Tool | What we set up | What it solves |
| --- | --- | --- |
| **Specs** | `docs/specs/A-demo.md`, `B-tools.md`, `C-detector.md`, `D-investigator.md` | each session gets a complete brief on its own; no retyping context |
| **CLAUDE.md** (root) | test commands, contract freeze, ownership rule, "prove with output", never read `.env` | the rules every session loads automatically |
| **CLAUDE.md** (nested) | `apps/demo-service/CLAUDE.md`: OTel preload, Views, logging rules. `apps/traceops/CLAUDE.md`: provider interface, evidence rules | area-specific gotchas load only when working in that folder |
| **Hooks** | a `PreToolUse` guard on Edit/Write; a `PostToolUse` typecheck | ownership and contract freeze are enforced, not just requested |
| **Slash commands** | `/verify`, `/contract-check`, `/steer`, `/s1-run`, `/handoff` | one word instead of a paragraph, done the same way every time |
| **Skills** | `scenario-runner`, `contract-change` | know-how Claude pulls in when the task needs it |
| **Subagents** | `contract-guardian`, `test-runner` | review and noisy test output stay out of the main context |
| **Permissions** | allow tests, typecheck, git read commands; deny reading `.env` | fewer prompts across four sessions, and a hard wall around the secret |
| **Built-ins** | plan mode, worktree sessions, `/code-review`, `/security-review`, `/clear`, `/compact` | planning, isolation, independent review, context hygiene |

### Specs: one file per session

Each spec is the session's whole brief. Start the session in plan mode with: "Read `docs/specs/B-tools.md` and propose a plan." Every spec uses the same headings:

1. **Goal:** one sentence.
2. **Owns:** the directories it may edit. Everything else is read-only.
3. **Contracts:** the exact files and sections it implements (for example `tools.md` §2–§7).
4. **Inputs:** what it can use (fixtures, `@traceops/contracts`, the existing `src/llm`).
5. **Acceptance:** the commands that must pass, and what their output must show.
6. **Out of scope:** what it must not build, to stop scope creep.
7. **Stop conditions:** "if a contract looks wrong, write `docs/proposals/<name>.md` and stop."

Specs are also strong video material. They show you decomposed the work before any agent touched code.

### Hooks: enforcement instead of instructions

An agent can forget a rule in CLAUDE.md, but it can't get past a hook. Two hooks in `.claude/settings.json`:

- **Path guard (`PreToolUse`, matcher `Edit|Write`).** The script reads the target file path from the hook input. It blocks any write to `packages/contracts/`, `docs/contracts/` or `.env`. It also blocks writes outside the directories owned by the current branch, looked up in `docs/OWNERSHIP.md`. A blocked write exits with code 2, and its message goes back to Claude: "this path belongs to session C; write a proposal instead."
- **Typecheck (`PostToolUse`, matcher `Edit|Write`).** It runs a fast typecheck for the edited workspace, so type errors surface right after the edit, not at merge time.

```json
{
  "hooks": {
    "PreToolUse": [
      { "matcher": "Edit|Write", "hooks": [{ "type": "command", "command": ".claude/hooks/guard-paths.sh" }] }
    ],
    "PostToolUse": [
      { "matcher": "Edit|Write", "hooks": [{ "type": "command", "command": ".claude/hooks/typecheck.sh" }] }
    ]
  }
}
```

In the video, a blocked write is the best possible answer to "how did you prevent conflicts?". Show one real block from the logs.

### Slash commands

Store them as prompt files in `.claude/commands/` (or as user-invocable skills; both appear as `/name`).

| Command | What it does |
| --- | --- |
| `/verify` | runs tests and typecheck for the session's workspace plus the contracts package; shows the raw output; never says "done" without it |
| `/contract-check` | `git diff --stat main -- packages/contracts docs/contracts`; must be empty, otherwise it explains why |
| `/steer <note>` | appends a timestamped line to `docs/build-log.md` with your correction |
| `/s1-run` | checks the stack is up, runs the S1 load profile, waits for the incident, prints the validity gate and the report status |
| `/handoff` | writes a short status note for the session: done, verified, not done, open questions. Use it before merge or `/clear` |

### Skills

A skill is a folder in `.claude/skills/<name>/` with a `SKILL.md` and optional scripts. Claude loads it when the task matches its description. Use skills for procedures with several steps that more than one session needs.

- **`scenario-runner`:** how to run S1 or S2 correctly: baseline ≥ 90 s, restart with the fault, load until detection plus 3 minutes, drop to 6 req/s, a ≥ 5-minute cool-down. Plus a script that does it. Sessions A and the integration session both need it.
- **`contract-change`:** the change procedure: one commit with markdown, package and tests, the reason stated, and fixtures recaptured if telemetry changed. It keeps v1.2 (retrieval, Tier 2) disciplined too.

### Subagents

Define them in `.claude/agents/<name>.md` with their own tools and model. Each one works in its own context window and returns only a summary.

- **`contract-guardian`** (read-only: Read, Grep, Glob; strongest model). Given a branch diff, it checks every metric name, field, table column and schema against the contracts. It reports mismatches with file and line. Run it before `/code-review` on each branch.
- **`test-runner`** (Bash only; a cheaper model such as Sonnet or Haiku). Runs the suites and returns only the failures with likely causes. Full test logs never fill the builder's context.
- **Built-in `Explore`** for questions like "where do the fixtures define the S1 window?", so the main session doesn't read files it doesn't need.

### Habits that save the most time

- **Plan mode first, every session.** A corrected plan costs a minute; corrected code costs an hour.
- **One task per session, `/clear` between tasks.** A long session drifts. Use `/handoff`, then start clean.
- **Pick the model per job.** Use the strongest model for the investigator and integration. A cheaper model is fine for adapters, migrations and test running.
- **Run things in the background.** The 2-minute otel-lgtm start-up and scenario runs go in background shells while the session keeps working.
- **Ask for proof, not reassurance.** "Show the test output" and "show the query result" every time.
- **Collect the numbers from the tools.** Usage reports for tokens and cost, `git log` for commits, exported transcripts for the video. Don't reconstruct them from memory afterwards.

## Timeline, risks and open questions

The plan reaches a live S1 run by midday on 20 November, leaving the afternoon for stretch work and the evening for recording. The times are targets, not measurements.

1. **19 Nov, first hour:** Wave 0 setup.
2. **19 Nov, rest of the day:** Wave 1, four parallel sessions. Review plans, steer, log corrections.
3. **20 Nov, morning:** Wave 2: review, merge, first live S1 run.
4. **20 Nov, midday gate:** if S1 works live, start S2 and the evaluation harness. If not, spend the afternoon on S1 alone.
5. **20 Nov, evening:** stop the code. Rehearse once from an outline, record one uncut walkthrough of 15–20 minutes, submit before 11:59 PM IST.

| Risk | What happens | Fallback |
| --- | --- | --- |
| Groq rate limits (8,000 tokens per minute; one investigation uses about 12,700 input tokens) | 429 waits of 30 s or more mid-run; the daily limit is unknown | retry cap of about 60 s; check the daily limit in the Groq console first; narrate a live 429 as recovery |
| The model writes literal numbers instead of `{key}` placeholders | report fails validation after the repair round | it's stored as unvalidated, which is correct behaviour and worth showing |
| S2 drifts under screen recording (it runs at CPU saturation) | an invalid S2 run | the validity gate marks it invalid; S2 is stretch anyway |
| Integration seams break in Wave 2 | lost hours on 20 Nov | contracts + fixtures limit it; merge C first, D last |
| Time runs out | no live demo | the S1 run saved in Wave 2 is the recording fallback |

**Open questions:**

- What is the Groq account's daily token limit? It decides whether the 5-run evaluation is possible.
- Does the detector behave as expected in S2 (only the latency rule fires)? Untested until the detector exists.
- Redaction patterns have no test corpus, because the demo app logs no secrets. Is a small synthetic corpus worth adding?

## Glossary

| Term | Meaning |
| --- | --- |
| OpenTelemetry (OTel) | the standard library that makes demo-service emit metrics and logs |
| otel-lgtm | one Docker image bundling Prometheus, Loki and Grafana, with an OTLP receiver |
| Prometheus / PromQL | metrics store and its query language |
| Loki / LogQL | log store and its query language |
| p95 | 95th-percentile latency: 95% of requests are faster than this |
| Connection pool | the 10 reusable Postgres connections demo-service shares; a leak keeps them all busy |
| Event-loop utilisation | how busy Node's single thread is (1.0 = fully busy); the key S2 signal |
| Symptom rule | a detection rule on what users feel (latency, errors), never on a guessed cause |
| Incident | a record opened when a symptom rule fires; holds symptoms only |
| Evidence row | one stored tool call: query, window, result and computed stats (`ev_N`) |
| `{key}` placeholder | how the report writes a number: bound to an evidence value so the validator can check it |
| Validator V0–V8 | deterministic checks that every claim cites real evidence and every number matches it |
| Repair round | one retry where the model sees the validator's violations and fixes its report |
| Validity gate | checks from telemetry that a scenario run actually produced its fault before it's graded |
| `SKIP LOCKED` | Postgres feature that lets workers claim queue jobs without blocking each other |
| Worktree | a separate git checkout on its own branch, so parallel sessions don't touch each other's files |
| Groq / gpt-oss-20b | the LLM provider and model the investigator uses |
