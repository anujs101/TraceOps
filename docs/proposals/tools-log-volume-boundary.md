# Proposal: `log_volume`'s first point counts one step before the window

**From:** main session (H merge review) · 2026-11-22 · **Status:** v1.8: ACCEPTED as item 7 (option C) of `docs/proposals/contracts-v1.8.md`; applied on `contracts/v1.8`.
**Touches:** `docs/contracts/tools.md` §6 (v1.7 wording). Frozen.

## Problem
v1.7 says `log_volume`'s `sum` is "the true count over the window". That is not quite true:
- Loki `query_range` evaluates at `start, start+step, …, end`.
- Each point counts `(t − step, t]`.
- So the point at `start` counts `(start − step, start]`: up to one step of lines from **before** the window.

With the v1.7 selector `[${step_s}s]`, that spill is a full step (60 s for S1/S2 windows, 120 s for a 60-min window). Under v1.6's `[1m]` it was 1 minute, so the defect predates v1.7, but the v1.7 text now overstates the guarantee.

## Evidence
- `/code-review` of `session/H-tools-report` (2026-11-22), finding on `apps/traceops/src/tools/log-volume.ts:17`.
- Not measured live. The effect is largest when an incident window starts right after a burst. `deriveWindows` puts the baseline/incident boundary at `started_at − 2 min`, so the incident window's first point counts the last baseline step.

## Proposed change (pick one)
- **A.** Query from `start + step`, so points cover exactly `(start, end]`. This changes the first timestamp and `points` by one. The fixture replays need checking.
- **B.** Keep the query and drop the point at `start` before computing `stats`.
- **C.** Keep the behaviour and fix the wording: "`sum` counts `(start − step_s, end]`".

C is the smallest change, A the most correct. Affected: H's successor (`src/tools/`), and `tools.md` §6.
