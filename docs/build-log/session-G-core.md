# Build log: session-G-core

- Baseline (main after v1.7, Postgres up, `TRACEOPS_DATABASE_URL` inline): typecheck green; tests contracts 131, demo-service 16, @traceops/app 594, web 48; 0 skipped. These are the floor.
- Plan correction (user): the local per-round type in `src/db/store.ts` is named exactly `ReportAttempt` = `{ round; validation: 'passed'|'failed'; violations; warnings }`. H defines the canonical one in `src/report/generate.ts` with the same name and shape; main replaces the local copy with an import at merge. Note: `generate.ts` on main already exports a *different* `ReportAttempt` (`{ round, output, validation: ValidationResult }`), so H has to reshape or rename that one.
- Step 1 (reopen): red before the change, 4 failed | 29 passed (the 3 reopen tests and `jobTrigger`, which returned `'manual'` for `:reopen:1`); green after. Also fixed `jobTrigger`: a `:reopen:<n>` key is `auto`, otherwise every reopen investigation would be recorded as `manual`.
