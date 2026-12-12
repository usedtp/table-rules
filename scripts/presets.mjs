import { log } from "./diag.mjs";
import { MODULE_ID, MASTER, allowed } from "./settings.mjs";
import { PRESETS, checkValue } from "./contract.mjs";
import { registrations } from "./registry.mjs";
import { save } from "./sync.mjs";

/*
 * One-click presets. "strict" turns the master off, so every registered module follows the 2024 PHB; rule values are
 * kept for the next time house rules are on. "newPlayers" turns the master on and sets each rule to its new-player
 * value: the value the module gives in the rule's `presets.newPlayers`, else its setting's default (the PHB value).
 */

/**
 * New-player values for modules that registered before presets existed: rules that cut bookkeeping and prompts.
 * A module that gives any of its rules a `presets` value replaces its whole entry here.
 */
export const BUILT_IN = Object.freeze({
  "wm5e-auto-masteries": { pushFull: true },
  "light-cantrip": { allowHandoff: true, untilDismissed: true }
});

/** The value a rule takes under "newPlayers", or undefined when it has no valid value. */
function newPlayerValue(moduleId, rule, ownPresets) {
  const given = ownPresets ? rule.presets?.newPlayers : BUILT_IN[moduleId]?.[rule.key];
  const value = given !== undefined ? given : rule.default;
  return checkValue(rule.type, value, rule.choices) ? value : undefined;
}

/** The changes one preset makes, as applyChanges takes them, or null for an unknown preset. */
export function presetChanges(preset) {
  if (preset === "strict") return [{ moduleId: MODULE_ID, key: MASTER, value: false }];
  if (preset !== "newPlayers") return null;
  const changes = [{ moduleId: MODULE_ID, key: MASTER, value: true }];
  for (const m of registrations()) {
    const own = m.rules.some(r => r.presets);
    for (const r of m.rules) {
      const value = newPlayerValue(m.moduleId, r, own);
      if (value !== undefined) changes.push({ moduleId: m.moduleId, key: r.key, value });
    }
  }
  return changes;
}

/** The preset the world matches now: "strict", "newPlayers", or null when the rules are set by hand. */
export function currentPreset() {
  if (!allowed()) return "strict";
  return presetChanges("newPlayers").every(c => game.settings.get(c.moduleId, c.key) === c.value) ? "newPlayers" : null;
}

/**
 * Public api: apply a preset in one Save (GM only). `notice` as applyChanges. Returns { done, rejected }.
 */
export async function applyPreset(preset, { notice } = {}) {
  const changes = PRESETS.includes(preset) ? presetChanges(preset) : null;
  if (!changes) {
    log().warn(`unknown preset "${preset}"`, { preset });
    return { done: [], rejected: [{ preset, reason: "unknown preset" }] };
  }
  const result = await save(changes, { notice: ["all", "gm", "none"].includes(notice) ? notice : "all" });
  if (result.done.length) log().info(`preset applied: ${preset}`, { preset, changes: result.done });
  return result;
}
