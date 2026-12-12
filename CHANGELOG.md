# Changelog

## 0.5.0
- Presets in the Table Rules window (GM): one click sets every registered module's house rules for the night, in one Save.
  - **Strict 2024 PHB:** house rules off. Every module follows the 2024 PHB. Your rule choices are kept for the next time house rules are on.
  - **New players:** house rules on, set to cut bookkeeping and prompts: Light lasts until dismissed and an ally can hand an object over to be lit (Light Cantrip), and Push always goes the full 10 ft without asking (WM5E Auto Masteries). Every other rule goes back to its 2024 PHB value.
  - The window shows which preset is in use, or Custom. Players see it too, read only.
- For module authors: a rule can give its New players value with `presets: { newPlayers: value }`, so modules that register later are covered. New api: `PRESETS`, `applyPreset(preset, { notice })` (GM only) and `currentPreset()`. Contract 1 is unchanged; older registrations still work.

## 0.4.0
- Requires usedtp Logger 1.9.0 and uses its shipped adapter (scripts/diag.mjs). Without the logger, a report now says it was not saved instead of "queued". Nothing else changes in play.

## 0.3.2
- The self-test no longer writes the master switch or the chat notice setting. Before, a reload during a run could leave the master off, and the next load then turned off every module's house rules.
- The self-test opens its own copy of the window, so the GM's open Table Rules window and unsaved edits are left alone. Its test card is whispered to GMs.

## 0.3.1
- The Error and Unclear buttons on a "House rules changed" card work only when a GM wrote the card. A look-alike card posted by a player shows no buttons. A click reads the card again, so an edited or deleted card reports nothing.

## 0.3.0
- Stable contract for other modules (contract 1, README "For module authors"): `api.contract`, `MASTER`, `WINDOW_ID`, `ruleInput()`, `check()`, `setAllowed()`. The api object can no longer be changed by other code.
- `applyChanges` writes only registered house rules and the hub's own settings, with a value of their type. Anything else is rejected with a reason instead of being written, and one bad change no longer stops the rest. It now returns `{ done, rejected }` and takes `{ notice: "all" | "gm" | "none" }`; the old `whisper: true` still means "gm". The test-only `only` option is gone from the api.
- The window warns when a Save had changes it could not write.
- The `tableRules.changed` hook is removed: it fired only in the browser that saved. Use your own setting's `onChange`.
- The players' notice now says the GM has hidden the window. It no longer promises the values are private: any client can read them.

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
