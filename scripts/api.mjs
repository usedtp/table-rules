import { CONTRACT, MASTER, WINDOW_ID, PRESETS, ruleInput, check } from "./contract.mjs";
import { allowed } from "./settings.mjs";
import { register, rules } from "./registry.mjs";
import { applyChanges, setAllowed } from "./sync.mjs";
import { open } from "./app.mjs";
import { applyPreset, currentPreset } from "./presets.mjs";

/** game.modules.get("table-rules").api. What each name means is the contract in README "For module authors". */
export const api = Object.freeze({
  contract: CONTRACT, MASTER, WINDOW_ID, ruleInput, check,
  register, rules, open, allowed, applyChanges, setAllowed,
  PRESETS, applyPreset, currentPreset
});
