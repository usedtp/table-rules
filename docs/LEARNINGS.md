# Learnings for agents working on table-rules

One line each: what happens, what to do, date, how checked. Shared usedtp facts (CI, test kit, logger API, v14 sockets) are in usedtp-logger docs/LEARNINGS.md; read that first.

## CI and tests
- CI is the shared usedtp workflow, pinned by SHA in .github/workflows/check.yml (both the `uses` SHA and `ci-ref`). Tests import the shared mock from the devDependency `usedtp-logger` (same SHA); `npm install` once before `npm test`. (2026-12-11)
- The shared kit lacks setting definitions (`game.settings.settings`), `registerMenu`, `ChatMessage`, `ApplicationV2` and `user.isSelf`; tests/helpers/env.mjs adds them. (2026-12-11)
- The shared check fails a module whose usedtp-logger minimum is below an API it calls. table-rules exported `dryRunSetup` (logger 1.3.0) while requiring 1.1.2; fixed in 0.2.1. (2026-12-11, ci/check-module.mjs run locally)
