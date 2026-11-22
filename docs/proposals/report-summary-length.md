# Proposal: keep the 600-char summary limit, but tell the model about it

**From:** main session (post-submission close-out) · 2026-11-22 · **Status:** APPLIED in `b3436b2` (contracts v1.7, merged `d3e71d5`)
**Touches:** `packages/contracts/src/report.ts` (V0 message, `ReportApi.summary` description), `docs/contracts/evidence-and-report.md` §2. Frozen.

## Problem
Eval round 3, S2 run 1 (`docs/runs/s2-20261119T205146Z`) had the correct top hypothesis (`cpu_saturation`, high). It failed only V0: `summary must be <= 600 chars`, with a 605-char summary. It was one of only two S2 reports with the right answer on top (the other, `s2-20261119T191005Z` in round 2, failed on 17 bare numbers).

## Evidence: final summary length in all 17 stored runs
| | n | min | median | max | > 600 | 566–600 |
|---|---|---|---|---|---|---|
| S1 | 9 | 418 | 483 | 591 | 0 | 1 |
| S2 | 8 | 395 | 530 | 605 | 1 | 2 |
| all | 17 | 395 | 513 | 605 | 1 | 3 |

`repair_attempted` is true in all 17. Nothing tells the model the limit:
- `apps/traceops/src/investigator/prompt.ts:116` only says "The summary contains no numbers."
- `ReportApi.summary` is a bare `z.string()` with no description.
- The V0 message doesn't say how long the summary was.

The repair-round rule text (`repair-prompt.ts` V0) mentions "summary ≤ 600 characters", but only in a list with five other schema rules. Whether the 605 came from the first attempt or from the repair can't be told from storage (see `report-attempt-violations.md`).

## Why not raise the limit
The limit exists so the summary fits the verdict card. Raising it to 650 would have passed one run out of 17, and the model would still be writing blind: the distribution clusters below 600 by chance, not by design. The fix is information, not headroom. Server-side validation is not weakened.

## Proposed change
1. `report.ts`: the V0 message gives the length, e.g. `summary is 605 chars; must be <= 600 (cut at least 5)`. This tells the repair round exactly what to do.
2. `ReportApi.summary`: `.describe('Plain prose, at most 600 characters. No numbers and no {placeholders}.')`. JSON-Schema `description` is accepted by both strict modes; the contract commit checks it against `structuredOutputProblems`, `groqStrictProblems` and the DeepSeek strict check.
3. `evidence-and-report.md` §2: the `summary` comment states the limit and the description.
4. Code, session H: the investigator prompt sets a soft target of ≤ 450 chars, about the S1 median, which leaves 150 headroom. `repair-prompt.ts` V0 points at the measured length.

## Affected
Contract commit, plus H for the prompt and repair text.
