# Session K: follow-up in API + UI

Rules: commit per step, never commit package-lock.json, never push, no live LLM, dev API on :4100 only.
Hard stop: 23:00 IST no new work; no test runs after 23:15.

## Steering
- Seed two follow-up cases: (a) failed initial db_pool_exhaustion -> validated follow-up cpu_saturation (banner), (b) follow-up agrees with initial (no banner).
- Screenshots from the seed are named `docs/assets/phase2-followup-seed.png` and captioned as seed data. The real screenshot comes from J's live S2 run after J merges.

## Log
- 0: started 14:4x IST. J not merged and no stored run has two investigations, so seed is the fallback.
- 1: `seed-followup.ts` (two pairs via the real investigate() pipeline: REVISED db_pool→cpu_saturation, AGREES db_pool→db_pool), `seed-s1.ts` exports `run` etc. with options, dev-server honours `TRACEOPS_DEV_PORT` (use 4100). 4 API tests; the validator passed the cpu_saturation follow-up. Categories are seed data only.
- 2: `reportUnreadable` = !report_parsed (heuristic dropped); list test covers unparseable-but-passed and parseable-but-failed with zero hypotheses.
- 3+4 (built together, one commit): labels Initial / Follow-up after resolution / Manual, "follows <link>" on follow-up rows, `lib/conclusion.ts` (pickConclusion over the latest episode; banner from the two categories) and `ConclusionCard`. 7 tests in `test/followup.test.tsx` (labels, link, validated follow-up wins, banner iff categories differ, failed follow-up does not override, older episode ignored). Existing views unchanged (step 5): full web suite 74 passed.
- Acceptance: /verify green (app 623 with DB URL, 0 skipped; web 74). /contract-check UNCHANGED. Seed screenshots saved (phase2-followup-seed.png, phase2-followup-agrees-seed.png). Real S2 screenshot pending J merge. Handoff written.
