# Table Rules

One GM window for every usedtp module's house rules, behind one "Allow house rules (homebrew)" switch. Foundry VTT v14, dnd5e 6.

It is optional. With Table Rules off or removed, each module shows its house rules on its own settings page and keeps its values.

## Install
Manifest URL: `https://github.com/usedtp/table-rules/releases/latest/download/module.json`

## Requirements
- usedtp Logger 1.9.0 or newer (installed as a dependency).
- Modules that register rules: WM5E Auto Masteries 2.10.0+, Light Cantrip 1.4.0+.

## Use
Game Settings > Configure Settings > Table Rules > Open Table Rules.

- **GM:** tick the master switch, tick rules, Save. Only changed values are written. Cancel discards.
- **Master off:** 2024 PHB only. Rule rows are disabled and keep their values.
- **Presets (GM):** one click, saved at once. **Strict 2024 PHB** turns house rules off and keeps your rule choices. **New players** turns them on with the rules that cut bookkeeping and prompts (Light lasts until dismissed, ally hand-off for Light, Push always the full 10 ft) and every other rule at its 2024 PHB value. The window shows which preset is in use, or Custom.
- **Players:** the same window, read only. Or, if the GM hides it, a notice saying so.

**First load:** the master starts off. Any module whose "Allow house rules" was on is set to off. If you were using house rules, tick the master switch and Save.

## Settings (edited in the window)
| Setting | Default | Meaning |
|---|---|---|
| Allow house rules (homebrew) | off | Master switch for every registered module |
| Players see this window | Read-only list | Or GM only |
| Chat notice to everyone when a rule changes | off | One public card per Save, with Error and Unclear buttons |

## For module authors
Contract version 1 (`api.contract`). Anything below changes only with a new contract number and a major CHANGELOG note.

```js
// In "setup". Table Rules sets its api in "init".
const hub = game.modules.get("table-rules");
if (hub?.active) hub.api.register("my-module", {
  title: "My Module",
  allowKey: "allowHomebrew",
  rules: [
    { key: "someRule", label: "...", hint: "...", phb: "PHB: ..." },
    { key: "someChoice", type: "choice", label: "...", phb: "PHB: ...", choices: { off: "...", a: "..." } },
    { key: "easierRule", label: "...", presets: { newPlayers: true } }
  ]
});
```
`presets` is optional. `newPlayers` is the value the rule takes under the New players preset; a rule with none takes its setting's default, which must be its 2024 PHB value. Strict 2024 PHB needs no value: it turns house rules off. Once any of your rules gives a `presets` value, Table Rules' built-in New players list for your module is no longer used.

Register your own settings with `config: !game.modules.get("table-rules")?.active`. Add `"recommends"`, never `"requires"`. React to a change with your own setting's `onChange`, which runs on every client.

| api | What it does |
|---|---|
| `register(moduleId, def)` | Lists your rules. Returns `{ registered, skipped }`. A rule is skipped if its setting is not registered, it has no key, an unknown `type` or a choice rule has no choices. A bad `presets` value is dropped with a warning; the rule stays. |
| `check(def)` | The same shape checks without Foundry: `{ ok, problems: [[key, reason]] }`. |
| `rules()` | Every registered module with its current values. |
| `allowed()` | The master switch. |
| `setAllowed(value, { notice })` | GM only. Sets the master and every registered module's allow key with it. Never write `allowHouseRules` with `game.settings.set`: that skips your allow key. |
| `applyChanges(changes, { notice })` | GM only. One Save of `[{ moduleId, key, value }]`. Only the hub's keys and registered allow and rule keys, with a value of their type, are written. Returns `{ done, rejected }`; each rejected change has a `reason`. `notice`: `"all"` (default, public card), `"gm"` (whispered to GMs) or `"none"`; a card is posted only while the chat notice setting is on. |
| `open()` | Opens the window. |
| `PRESETS` | The preset ids: `"strict"`, `"newPlayers"`. |
| `applyPreset(preset, { notice })` | GM only. Applies a preset in one Save, as `applyChanges`. Returns `{ done, rejected }`. |
| `currentPreset()` | `"strict"`, `"newPlayers"`, or `null` when the rules are set by hand. |
| `MASTER`, `WINDOW_ID`, `ruleInput(moduleId, key)` | The master setting key, the window id and the CSS selector of a rule's control, for self-tests. |

Node tests can run the same checks: add the devDependency `"table-rules": "github:usedtp/table-rules#<commit sha>"` and `import { check } from "table-rules/contract"`.

Every rule value is a world setting, so any client can read it. "GM only" hides the window, not the values.

## Reporting a problem
"Report a problem" in the window, or Error and Unclear on a chat notice. Both go to usedtp Logger, as do all errors.

## Self-test
Runs once per new version in the GM's browser. It uses a pretend module and never writes the master switch, the player view or the chat notice setting, so a run cut short changes nothing. It opens its own copy of the window and whispers its one test card to GMs, then deletes it.

## Development
`npm install`, then `npm test` (prints only failures; `npm run test:verbose` prints all). Every PR runs the shared usedtp checks (`.github/workflows/check.yml`).

## Release
Bump `version` in module.json (and its `download` URL), add a CHANGELOG entry, merge the PR. The workflow does the rest.
