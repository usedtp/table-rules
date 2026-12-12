# Learnings for agents working on table-rules

One line each: what happens, what to do, date, how checked. Shared usedtp facts (CI, test kit, logger API, v14 sockets) are in usedtp-logger docs/LEARNINGS.md; read that first.

## CI and tests
- CI is the shared usedtp workflow, pinned by SHA in .github/workflows/check.yml (both the `uses` SHA and `ci-ref`). Tests import the shared mock from the devDependency `usedtp-logger` (same SHA); `npm install` once before `npm test`. (2026-12-11)
- Tests run on kit v2 (`installWorld`, usedtp-logger bd31fd3): chat cards are the kit's ChatMessage documents (`env.message()`, `env.cards` from the create hook), the logger is the kit's `UsedtpLogger.forModule`. Still added in tests/helpers/env.mjs, marked KIT-GAP: setting definitions (`game.settings.settings`), `registerMenu`, `settings.storage`, `ApplicationV2`, `user.isSelf`. (2026-12-11)
- Coverage floor is on: coverage-baseline.json holds each scripts/ file's line percent; `npm run check` and CI fail when a file drops below it or a new scripts/ file is loaded by no test. After adding tests, raise the figures with `node node_modules/usedtp-logger/ci/coverage.mjs --write`. Lowest: diag.mjs 72 (logger-missing paths), app.mjs 85 (render needs a real DOM). All tests are node:test; none wait on real timers. (2026-12-11)
- The shared check fails a module whose usedtp-logger minimum is below an API it calls. table-rules exported `dryRunSetup` (logger 1.3.0) while requiring 1.1.2; fixed in 0.2.1. (2026-12-11, ci/check-module.mjs run locally)

## Contract (0.3.0)
- Consumers use only what README "For module authors" lists (contract 1, `api.contract`). The pure checks live in scripts/contract.mjs, exported as `table-rules/contract` for consumer Node tests. Raise CONTRACT only for a breaking change. (2026-12-11)
- `save()` in sync.mjs is the internal write (window, self-test, with `only` and `force`); `api.applyChanges` wraps it with validation and no test knobs. It returns `{ done, rejected }`, not an array. (2026-12-11)
- flight-plan's self-tests still write `allowHouseRules` with `game.settings.set` (skips write-through) and pass `{ whisper: true }`; whisper is kept as an alias of notice "gm". Move them to `api.setAllowed` in flight-plan's own session. (2026-12-11, grep of flight-plan)

- Presets (0.5.0): a rule's New players value comes from its own `presets.newPlayers`, else the built-in list in scripts/presets.mjs (for WM5E and Light Cantrip, which register without presets), else its setting's default. The registry reads that default from `game.settings.settings` at register time; the live self-test checks Foundry's setting config carries `default`. (2026-12-12, tests/presets.test.mjs)
- A preset is one `save()`, so it is GM only, writes the master first and posts at most one card. Strict only turns the master off; rule values are kept. The self-test checks New players on the pretend module's rules only and never applies a preset, because that would write the master (TR-2). (2026-12-12)

## Self-test (0.3.2)
- The suite writes no hub setting. Write-through and reconcile are tested on the pretend module only; the notice step uses `save(..., { force: true, notice: "gm" })` so the chat notice setting stays as the GM left it. A Node test runs the suite on the mock and fails on any `table-rules.*` write. (2026-12-11)
- The window step opens `new (appClass())({ id: "table-rules-selftest" })`; reusing `open()` re-rendered the GM's window and dropped unsaved edits. (2026-12-11)

## Logger adapter (0.4.0)
- scripts/diag.mjs is the logger template; the adapter calls `UsedtpLogger.forModule` on every `log()`, so tests set `globalThis.UsedtpLogger` (tests/helpers/env.mjs) and must not count register calls. (2026-12-11)

- Test kit pinned to usedtp-logger 1.15.0 (e2847d3), which now has what this repo's helper added as KIT-GAP lines (settings definitions, DialogV2, user targets and isActiveGM, wall defaults, grid measuring, Combat#scene, game.time and more); those lines are gone. A kit getter can still be overridden by setting it on the document (`actor.statuses = new Set(...)`). Move the pin to a newer logger commit the same way: package.json and check.yml together, then `npm install`. (2026-12-12, npm run check)

## 2024 rules only (usedtp Logger 1.16.0)
- The 2024 PHB, DMG and MM are the rule set. Never take dnd5e content that could be the 2014 version: no 2014 compendium ids (dnd5e.items, spells, monsters, classes, races and the other non-24 packs), no search across every compendium. In a self-test use `t.find2024(documentName, name)` and `t.notRun` when no 2024 copy exists. Dec 12 2026, checked against dnd5e 6.1.2 system.json pack flags.
- CI step "rules2024" (usedtp-logger ci/rules-2014.mjs) fails on those lookups and on 2014-only rule words (ci/rules-2014-terms.json, for example "Use an Object", "subrace", "Ki Point"). A line that truly needs one carries `rules-2024-ok: <reason>`. The logger's own self-test checks the world's Rules Version setting is Modern and that no world item is stamped 2014.
