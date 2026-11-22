# Build log: session-I-ui-api

- 13:40 | I | spec named `I-core.md` did not exist; used `I-ui-api.md`, log named `session-I-ui-api.md` | user confirmed the spec | request text said "I-core"
- 13:41 | I | `ReportAttempt` in generate.ts is `{round, output, validation: ValidationResult}`; persistence.md §1 says stored `{round, validation, violations, warnings}` (never the report text) | web `ReportAttempt` follows persistence.md and its readers accept both shapes; main swaps for H's import at merge | spec/contract mismatch to settle in H/G
- 13:44 | I | summary seam cannot tell "report unreadable" from a valid report with zero hypotheses (insufficient_evidence may have none): both have `top_hypothesis: null` | row says "Report unreadable" per spec §5.2 | seam is frozen; noted for the handoff
- 13:44 | I | steps 2 and 3 share `App.tsx` (summary load + polling gate), so they were committed together | one commit for both | per-step commits otherwise
- 13:47 | I | `BoundValue` already has exactly one declaration on this branch (Statement.tsx; Verdict/Signals import it), so no code change; checked with grep + tsc | covered by typecheck, no screenshot | OVERNIGHT.md finding was already resolved
- 13:47 | I | `scripts/load-run.ts` would have rejected every recorded run if validated with the strict contract Incident (older runs lack service/fingerprint/first_started_at/model) | validates the fields the UI reads against `Incident.pick(...)`, defaults service/model to 'unknown', skips a run that does not validate | no `zod` dep added to web
- 13:47 | I | F leftovers each have a test (leftovers.test.tsx, config.test.ts); no screenshots taken (none needed, dev API not started)
