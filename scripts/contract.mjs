// The Table Rules contract for other modules. Pure: no Foundry globals, so consumer Node tests can import it
// ("table-rules/contract" with a devDependency on this repo) and run the same checks the hub runs.
// Raise CONTRACT only when a change here would break a consumer; README "For module authors" lists what it covers.

export const CONTRACT = 1;
export const HUB_ID = "table-rules";
/** The hub's master switch setting. Write it with api.setAllowed, never with game.settings.set (that skips write-through). */
export const MASTER = "allowHouseRules";
/** The hub's own world settings and the values each takes. */
export const HUB_KEYS = { [MASTER]: "boolean", playerView: ["read", "gm"], chatNotice: "boolean" };
/** Id of the Table Rules window (foundry.applications.instances.get(WINDOW_ID)). */
export const WINDOW_ID = "table-rules";
/** CSS selector for a rule's control in the window. */
export const ruleInput = (moduleId, key) => `[name="rule:${moduleId}:${key}"]`;

const TYPES = ["boolean", "choice"];

/** Why a rule definition would be skipped, or null when it is fine. Does not check that the setting exists. */
export function checkRule(rule) {
  if (!rule || typeof rule !== "object") return "rule is not an object";
  if (typeof rule.key !== "string" || !rule.key) return "rule has no key";
  const type = rule.type ?? "boolean";
  if (!TYPES.includes(type)) return `unknown rule type "${type}"`;
  if (type === "choice" && !Object.keys(rule.choices ?? {}).length) return "choice rule has no choices";
  return null;
}

/**
 * Check a register() definition without Foundry: { ok, problems } where problems lists [key, reason].
 * The hub also skips keys whose setting is not registered; that needs Foundry and is not checked here.
 */
export function check(def) {
  const problems = [];
  if (typeof def?.allowKey !== "string" || !def.allowKey) problems.push([null, "definition has no allowKey"]);
  if (def?.rules !== undefined && !Array.isArray(def.rules)) problems.push([null, "rules is not a list"]);
  for (const rule of Array.isArray(def?.rules) ? def.rules : []) {
    const why = checkRule(rule);
    if (why) problems.push([rule?.key ?? null, why]);
  }
  return { ok: !problems.length, problems };
}

/** Whether value is allowed for a rule (or hub key) of this type: a boolean, or one of the choice keys. */
export function checkValue(type, value, choices) {
  if (type === "boolean") return typeof value === "boolean";
  if (type === "choice") return typeof value === "string" && Object.hasOwn(choices ?? {}, value);
  if (Array.isArray(type)) return type.includes(value);
  return false;
}
