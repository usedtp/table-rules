import { log } from "./diag.mjs";

/*
 * Which house rules exist. Each module keeps its own setting keys; only their descriptions are held here,
 * never a copy of a value.
 */

const modules = new Map();

const exists = (moduleId, key) => !!game.settings.settings.has(`${moduleId}.${key}`);

/**
 * Register a module's house rules. A second call for the same module replaces the first.
 * Returns { registered, skipped } where skipped lists the keys that were left out.
 */
export function register(moduleId, { title, allowKey, rules = [] } = {}) {
  const skipped = [];
  const skip = (key, why) => {
    skipped.push(key);
    log().warn(`${moduleId}: ${why}`, { moduleId, key });
  };
  if (!allowKey || !exists(moduleId, allowKey)) {
    modules.delete(moduleId);
    skip(allowKey ?? null, `allow setting "${allowKey}" does not exist, module not registered`);
    return { registered: false, skipped };
  }
  const kept = [];
  for (const rule of rules) {
    const type = rule.type ?? "boolean";
    if (!rule.key || !exists(moduleId, rule.key)) { skip(rule.key ?? null, `setting "${rule.key}" does not exist, rule skipped`); continue; }
    if (type !== "boolean" && type !== "choice") { skip(rule.key, `unknown rule type "${type}", rule skipped`); continue; }
    if (type === "choice" && !Object.keys(rule.choices ?? {}).length) { skip(rule.key, "choice rule has no choices, rule skipped"); continue; }
    kept.push({
      key: rule.key, type, label: rule.label ?? rule.key, hint: rule.hint ?? "", phb: rule.phb ?? "",
      ...(type === "choice" ? { choices: { ...rule.choices } } : {})
    });
  }
  modules.set(moduleId, { moduleId, title: title ?? moduleId, allowKey, rules: kept });
  return { registered: true, skipped };
}

export const unregister = moduleId => modules.delete(moduleId);

/** Registrations sorted by title, optionally only some module ids. */
export function registrations({ only } = {}) {
  return [...modules.values()]
    .filter(m => !only || only.includes(m.moduleId))
    .sort((a, b) => a.title.localeCompare(b.title));
}

/** All registrations with their current values. */
export function rules(options) {
  return registrations(options).map(m => ({
    ...m,
    version: game.modules.get(m.moduleId)?.version ?? null,
    allowed: !!game.settings.get(m.moduleId, m.allowKey),
    rules: m.rules.map(r => ({ ...r, value: game.settings.get(m.moduleId, r.key) }))
  }));
}
