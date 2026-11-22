# Proposal: version strings followed by `).` are flagged as bare numbers

**From:** main session (post-submission close-out) · 2026-11-22 · **Status:** APPLIED in `b3436b2` (contracts v1.7, merged `d3e71d5`)
**Touches:** `packages/contracts/src/quantities.ts` (`classifyToken`) and `packages/contracts/test/quantities.test.ts`. Frozen.

## Problem
`classifyToken` removes trailing punctuation in two steps, and the order is wrong:
```ts
raw.replace(/^[("'`[]+/, '').replace(/[)"'`\],;!?]+$/, '').replace(/[.:]+$/, '')
```
For `(version 1.0.1).`, step 2 sees a trailing `.` and removes nothing. Step 3 removes the `.`, which leaves `1.0.1)`. That fails `SEMVER`, has no letter, and is classified as a `quantity`, so V3 fails with `unbound quantity "1.0.1)"`.

## Evidence (all 17 stored runs, `docs/runs/*/report.json`)
| run | path | text | violation |
|---|---|---|---|
| s1-20261119T181515Z | observations.6.statement | `… (version 1.0.1).` | V3 `"1.0.1)"` |
| s2-20261119T183517Z | timeline.2.event | `… on /products (version 1.0.1).` | V3 `"1.0.1)"` |

There are no other version-string hits. None of round 3's 18 bare-number violations involve a version string, so no round-3 verdict changes because of this fix alone. Both affected runs also have other V3 violations and stay `failed`.

## Proposed change
Strip both sets in one trailing class:
```ts
raw.replace(/^[("'`[]+/, '').replace(/[)"'`\],;!?.:]+$/, '')
```
`CLOCK`/`ISO` are unaffected (an internal `:` stays; a trailing `:` was already stripped).

## Test cases (each from a real run)
| text | before | after |
|---|---|---|
| `(version 1.0.1).` | quantity `1.0.1)` | identifier |
| `(version 1.0.1)` (s1-20261119T104115Z) | identifier | identifier |
| `versions 1.0.0 and 1.0.1)` (s2-20261119T185248Z) | identifier | identifier |
| `v1.0.1 rollout` (s2-20261119T205146Z) | identifier | identifier |
| `threshold 1).` (s2-20261119T185248Z) | quantity `1)` | quantity `1` (still flagged) |
| `HTTP 500).` with 500 in evidence | quantity `500)` (misses the allowlist) | allowed |
| `ELU 1.0` (s2-20261119T191005Z) | quantity `1.0` | quantity `1.0` (still flagged) |

## Affected
Contract commit only. The validator (`src/report/validator.ts`) calls `findUnboundQuantities` and needs no change.
