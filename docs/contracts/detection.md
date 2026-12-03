# Contract: deterministic detection and incidents

**Status:** frozen v1 (2026-11-17), amended v1.7 and v1.8 · **Executable source:** `packages/contracts/src/incident.ts` · **No LLM in this path.**

## 1. Principle
Rules fire on **symptoms** (latency, errors), never on suspected causes. The incident stores symptom values only.

## 2. Rule config (`config/rules.yaml`, validated by `RuleConfig`)
```yaml
rules:
  - id: http-latency-p95
    service: demo-service
    group: http-slo          # rules in one group share one incident
    query: latency_p95       # only symptom templates allowed: latency_p95 | error_ratio_5xx
    op: ">"
    threshold: 1.0
  - id: http-error-ratio
    service: demo-service
    group: http-slo
    query: error_ratio_5xx
    op: ">"
    threshold: 0.05
evaluation:
  interval_s: 15
  fire_after: 2
  resolve_after: 4
  query_timeout_s: 5
  reopen_window_s: 300
```

## 3. Rule state machine (per rule; in memory; rebuilt by re-evaluating on restart)
`ok → pending(n) → firing → recovering(n) → ok`. A breach while recovering → `firing`; OK while pending → `ok`.
**Missing data** (empty result, NaN, query error): no transition, logged and counted. It never resolves an incident.
v1.3: a healthy service with traffic and no 5xx evaluates `error_ratio_5xx` to **0** (`ok`), not empty, so an `http-slo` group can resolve. Only "no traffic at all" is still missing data for that rule.
The detector uses `/api/v1/query` (instant) with the same template strings as the tools.

## 4. Incident lifecycle
- **Fingerprint** = `sha256(service + ":" + group)` (hex, 64 chars).
- **Open** when the first rule in the group reaches `firing`. The partial unique index on open fingerprints makes a duplicate impossible. If one is already open, update `trigger` and `severity`.
- **Resolve** when every rule in the group is `ok`. **Reopen** if it fires again within `reopen_window_s` (`reopen_count++`).
- **Open + enqueue** happen in one transaction (job key `incident:<id>:auto`).
- **Reopen = new episode (v1.7).** In one transaction: `reopen_count++`, `status = open`, `resolved_at = null`, `started_at` and `detected_at` set to the new episode's values, and enqueue with job key `incident:<id>:reopen:<reopen_count>` (idempotent: a retried transaction repeats the same count). `first_started_at` is never changed. Reason: under v1.6 a reopen reused `:auto`, so it was never investigated, and its windows would have spanned the quiet gap (`docs/proposals/detection-reopen-job-key.md`).
- **Resolve + enqueue a follow-up (v1.8).** In one transaction: `status = resolved`, `resolved_at` set, and enqueue with job key `incident:<id>:followup:<reopen_count>` (idempotent: one follow-up per episode).
  - The follow-up is an ordinary investigation with the same prompt, tools and budget. Because it starts after the resolve, its `incident` window (§6) covers onset, saturation and recovery.
  - It **never reads an earlier report** (no hypotheses, text or evidence ids), so the model's own output never becomes model input. Its only extra input is the detector fact `Resolved at <resolved_at>.` in the user message.
  - **Stale follow-up:** if the incident's `reopen_count` no longer equals the job's `<reopen_count>` when the job is claimed (it reopened first), no investigation row is written and the job ends `done` with `last_error = 'superseded_by_reopen'`. The reopen has its own job.
  - Reason: S2's discriminator (the pool recovers when load drops) arrives minutes after the initial investigation ends (`docs/known-gaps.md`, "Evaluation design (S2)"; `docs/proposals/contracts-v1.8.md`).

## 5. Incident record
```ts
type Incident = {
  id: uuid; fingerprint: string; service: string; group: string;
  status: "open" | "resolved"; severity: "critical" | "warning";   // critical if every rule in the group fired
  first_started_at: IsoUtcMs; // v1.7: first breaching evaluation of the first episode; never changes
  started_at: IsoUtcMs;   // first breaching evaluation of the current episode (a reopen moves it)
  detected_at: IsoUtcMs;  // fire_after reached, current episode
  resolved_at: IsoUtcMs | null; reopen_count: number;
  trigger: { rule_id; query; threshold; observed; at: IsoUtcMs }[];   // ≥ 1
};
```

## 6. Investigation windows (`deriveWindows`, tested)
`started_at` is the current episode's start (v1.7), so a reopened incident's windows cover the new episode, not the gap after the previous one. Signature (v1.8): `deriveWindows(incident, investigationStart)`, reading `started_at` and `detected_at`.
- `incident` = [`started_at − 2 min`, investigation start]
- `baseline` = length `min(detected_at − (started_at − 2 min), 15 min)`, ending where `incident` starts. **v1.8:** anchored to detection instead of "the same length as `incident`". An initial investigation starts within ~1 s of `detected_at`, so its baseline is under 1 s shorter than under v1.7. A follow-up or a late manual re-run gets the same baseline as the initial investigation, instead of one reaching back before the healthy period.
- `allowed` = [`started_at − 60 min`, investigation start]: every tool window must lie inside

**Known effect:** both backends ingest with a lag of a few seconds, so the last ~10 s of `incident` may be incomplete when the investigation starts. The investigator's system prompt states this; it is not compensated.
