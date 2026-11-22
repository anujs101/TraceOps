# Contract: shared local environment and integration conventions

**Status:** v1.2 (2026-11-19; §4 DeepSeek variables and §6 DeepSeek specifics. v1.1 2026-11-18: §4 LLM variables and new §6. Everything else unchanged from frozen v1) · **Executable source:** `packages/contracts/src/environment.ts` · New in rc2 (fixes integration risks I2–I6).

## 1. Ports (single source: `PORTS`; a test asserts they're unique)
| Service | Port |
|---|---|
| Grafana (debugging only) | 3000 |
| Loki HTTP API (published explicitly, not by the upstream image) | 3100 |
| OTLP HTTP in | 4318 |
| Prometheus HTTP API | 9090 |
| PostgreSQL (one container) | 5432 |
| demo-service | 8080 |
| TraceOps API | 4000 |
| TraceOps UI (dev) | 5173 |

## 2. Containers and ownership
- **One compose file:** `infra/compose.yml`, owned by the **demo/infra session**. It contains `grafana/otel-lgtm:0.40.0` (`mem_limit: 2g`) and a pinned `postgres` image (`mem_limit: 256m`) with **two databases**, `demo` and `traceops`, created by an init script. The TraceOps session never edits it; it needs only env vars.
- demo-service, the load generator and TraceOps run as host Node processes during development (faster iteration, less memory). Containerising them is out of MVP scope.
- Measured footprint: otel-lgtm ≈ 0.9 GB idle, ready in ≈ 2 min from a cold start.

## 3. Runtime conventions
| Item | Decision | Why |
|---|---|---|
| Node | 24.x | installed (24.6.0) |
| Workspaces | npm workspaces: `packages/contracts`, `apps/demo-service`, `apps/traceops`, `apps/web` | one lockfile; contracts imported, never copied |
| demo-service module format | compiled to CommonJS, OTel bootstrap preloaded with `--require` | ESM hoisting silently disables instrumentation (spike finding) |
| TraceOps module format | free (ESM fine) | not instrumented |
| Contract types | import from `@traceops/contracts`; **no hand-written duplicates** | prevents drift |
| Tests | Vitest | used by the contracts package |

## 4. Configuration (env vars; no secrets in the repo)
| Var | Used by | Example |
|---|---|---|
| `DATABASE_URL` | demo-service | `postgres://demo:demo@localhost:5432/demo` |
| `TRACEOPS_DATABASE_URL` | TraceOps | `postgres://traceops:traceops@localhost:5432/traceops` |
| `PROMETHEUS_URL`, `LOKI_URL` | TraceOps | `http://localhost:9090`, `http://localhost:3100` |
| `LLM_PROVIDER` | TraceOps | `groq` (default) or `deepseek` (v1.2). Unknown values fail at startup |
| `GROQ_API_KEY` | TraceOps | **required**; read only by the Groq adapter; never logged, never in fixtures or `llm_calls` |
| `GROQ_BASE_URL` | TraceOps | `https://api.groq.com` (default). The API **host** only: groq-sdk appends `/openai/v1/...`, so a value ending in `/openai/v1` is rejected. https required (http only for localhost) |
| `GROQ_MODEL` | TraceOps | `openai/gpt-oss-20b` (default; the model id every live Groq response reported) |
| `GROQ_TIMEOUT_MS` | TraceOps | `30000` |
| `DEEPSEEK_API_KEY` | TraceOps | v1.2. **Required when `LLM_PROVIDER=deepseek`**; read only by the DeepSeek adapter; never logged, never in fixtures or `llm_calls` |
| `DEEPSEEK_BASE_URL` | TraceOps | v1.2. `https://api.deepseek.com` (default; DeepSeek's OpenAI-compatible host). The **host** only: the adapter appends `/beta` itself, because strict tool schemas are served only there (v1.7). https required (http only for localhost) |
| `DEEPSEEK_MODEL` | TraceOps | v1.2. `deepseek-flash` (default; confirmed live 2026-11-19: the API reports this model id) |
| `DEEPSEEK_TIMEOUT_MS` | TraceOps | v1.2. `30000` |
| `GROQ_REASONING_EFFORT` | TraceOps | unset, or `low` / `medium` / `high` |
| `FAULT`, `CPU_ITER`, `SERVICE_VERSION` | demo-service | see `scenario-db-pool.md` |

Secrets live only in the git-ignored `.env` at the repo root. `.env.example` (committed) lists the variables with no values.

## 5. Fixtures (integration contract for the TraceOps session)
- `packages/contracts/fixtures/<scenario>/` holds **raw** Prometheus and Loki API responses captured from real lab runs by `spike/pool-lab/capture-fixtures.sh`, plus a `manifest.json` (window, backend version).
- TraceOps adapters are tested against these. **Hand-written backend mocks are not allowed.** A test asserts every fixture matches the backend response schemas in `backend.ts`.
- When telemetry changes, recapture the fixtures and they must still pass.

## 6. LLM provider (v1.1; DeepSeek added in v1.2)
**Interface.** Investigator code depends only on `apps/traceops/src/llm/index.ts`: `createLlmProvider()` and the `LlmProvider` type. It never imports a provider SDK, which is used only inside `apps/traceops/src/llm/<provider>/`. `LlmProvider` has two capabilities:
- `chat()`: tool-calling turns (stage `investigate`)
- `structured()`: one JSON response constrained by a schema (stage `report`)

**Tool use and structured output are always separate requests.** Groq can't combine them in one request.

**Selection.** `LLM_PROVIDER` picks the adapter, and unknown values fail at startup. Adding a provider (for example DeepSeek) means adding an adapter directory, a value in `LLM_PROVIDERS` (`packages/contracts/src/llm.ts`), and its env vars here. No investigator code changes.

**Every adapter must:**
1. Map provider responses to the neutral types:
   - tool calls with their raw argument strings
   - stop reason `tool_calls | end | length | other`
   - usage as input/output tokens, or null if not reported
   - request id
2. For `structured()`, use the provider's strictest schema mode, and return parsed JSON. Server-side validation (`Report`, V0–V8) **always** runs afterwards, whatever the provider enforces.
3. Keep tool schemas and `ReportApi` within the provider's documented schema subset. They must pass `structuredOutputProblems()`, plus a provider-specific check such as `groqStrictProblems()`.
4. Map every SDK error into `LLM_ERROR_KINDS`, with `retry_after_ms` taken from the provider's header.
5. Disable the SDK's own retries, so every attempt is recorded.

**Groq specifics (implemented):**
- `groq-sdk`, `chat.completions.create`
- tools as `type: function`, `tool_choice: auto`
- structured output as `response_format: { type: 'json_schema', json_schema: { name, schema, strict: true } }`
- HTTP 400 with `tool_use_failed` or `json_validate_failed` → `invalid_generation`. Observed live, even in strict mode.

**DeepSeek specifics (v1.2; verified and amended in v1.7, adapter by session E in `src/llm/deepseek/`):**
- `openai` SDK against the OpenAI-compatible Chat Completions API at `DEEPSEEK_BASE_URL` + `/beta`, bearer auth with `DEEPSEEK_API_KEY`. `maxRetries: 0` (rule 5). Thinking mode disabled.
- `chat()`: every tool is sent as `type: function` with `strict: true`, `tool_choice: auto`.
- `structured()`: DeepSeek has no `json_schema` response format, so its strictest mode is **one forced strict tool call**: a single tool `submit_report` whose parameters are the `ReportApi` schema, forced via `tool_choice`; its parsed arguments are the result. Structured output stays a separate request from tool calling. `Report` and V0–V8 still run server-side.
- **Wire schema:** `minLength`, `maxLength`, `minItems`, `maxItems` and `uniqueItems` are stripped from the schemas sent to DeepSeek (strict mode rejects them); zod still enforces them locally. Today this is a no-op, because the contract API schemas use none of them.
- **Error mapping** (HTTP status → `LLM_ERROR_KINDS`): 401/402/403 → `auth` (402 = insufficient balance, needs the operator); 408 → `timeout`; 429 → `rate_limit` (`retry-after` honoured if sent); 503 → `capacity`; 500/504/other 5xx → `server`; other 4xx → `bad_request`; SDK timeout/connection/abort → `timeout`/`connection`/`aborted`. No 400 maps to `invalid_generation`: DeepSeek documents none and none has been seen live.
- **Verified:** one live smoke test (2026-11-19; strict mode accepted all 4 tool schemas and `ReportApi`, model id `deepseek-flash`) and eval rounds 2–3 on DeepSeek (`docs/runs/EVAL.md`, `EVAL-round3.md`). DeepSeek error codes other than success have not been seen live.

**Error handling:**
- **Retried:** only the kinds in `RETRYABLE_LLM_ERRORS`, with backoff that honours `retry_after_ms`.
- **Wait longer than the caller's cap:** the error is surfaced, not waited out.
- **Not retried:** `auth`, `bad_request`, `malformed_response` and `truncated`.
- **`schema_violation`:** handled by the single report repair round (`evidence-and-report.md` §4), not by retrying.
- **Records:** every attempt, failed or not, produces one `llm_calls` row (`persistence.md` §1a).
- **Error messages:** redacted of key-like strings before they're stored.
