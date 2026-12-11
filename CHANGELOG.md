# Changelog

## 0.2.1
- Requires usedtp Logger 1.3.0, the first version with the shared dry run this module uses. 1.1.2 passed Foundry's check and then failed the dry run. Nothing changes in play.
- Every PR now runs the shared usedtp checks. Tests use the shared Foundry mock and print only failures.

## 0.2.0
- The api has `applyChanges(changes, { only, whisper })`: the same one-Save write the window uses, for other modules (GM only; returns [] for a player). Nothing changes in play.

## 0.1.1
- The self-test can be dry-run from a pushed commit with usedtp Logger's shared dry run (`dryRunSetup()` in scripts/selftest.mjs). No change in play.

## 0.1.0
- First release. One window for the house rules of usedtp modules, behind one "Allow house rules (homebrew)" switch.
- The switch writes each module's own allow setting, and the active GM brings them back in line on load.
- Players see a read-only list. The GM can hide it, and can turn on a chat notice when a rule changes.
- Live self-test. Errors and reports go through usedtp Logger.
