import { log } from "./diag.mjs";
import { MODULE_ID, MASTER, allowed, hubValue } from "./settings.mjs";
import { registrations } from "./registry.mjs";
import { postNotice } from "./notice.mjs";

/** Write one world setting and tell listeners. A failure is logged and returns false. */
export async function write(moduleId, key, value) {
  try {
    await game.settings.set(moduleId, key, value);
  } catch (err) {
    log().error("setting write failed", err, { moduleId, key, value });
    return false;
  }
  Hooks.callAll("tableRules.changed", { moduleId, key, value });
  return true;
}

/** Give every registered module's allow setting the master's value. `only` limits it to some module ids. */
export async function writeThrough(value, { only } = {}) {
  for (const m of registrations({ only })) {
    if (!!game.settings.get(m.moduleId, m.allowKey) !== value) await write(m.moduleId, m.allowKey, value);
  }
}

/** On load, the active GM brings any allow setting that differs from the master back in line. */
export async function reconcile({ only } = {}) {
  if (!game.users.activeGM?.isSelf) return [];
  const master = allowed();
  const fixed = [];
  for (const m of registrations({ only })) {
    if (!!game.settings.get(m.moduleId, m.allowKey) === master) continue;
    log().warn(`${m.title}: "Allow house rules" did not match Table Rules, set to ${master ? "on" : "off"}`,
      { moduleId: m.moduleId, key: m.allowKey, value: master });
    if (await write(m.moduleId, m.allowKey, master)) fixed.push(m.moduleId);
  }
  return fixed;
}

const onOff = value => game.i18n.localize(value ? "TABLERULES.on" : "TABLERULES.off");

/** The words for one change, as shown on the chat notice. */
function describe(change) {
  if (change.moduleId === MODULE_ID) return { label: game.i18n.localize("TABLERULES.master"), text: onOff(change.value) };
  const rule = registrations().find(m => m.moduleId === change.moduleId)?.rules.find(r => r.key === change.key);
  const text = rule?.type === "choice" ? rule.choices[change.value] ?? String(change.value) : onOff(change.value);
  return { label: rule?.label ?? change.key, text };
}

/**
 * One Save. `changes` is a list of { moduleId, key, value }. Only values that differ are written.
 * `only` and `whisper` are for the self-test: limit write-through, and keep the notice card away from players.
 */
export async function applyChanges(changes, { only, whisper } = {}) {
  if (!game.user.isGM) return [];
  const done = [];
  // The master goes first so a module is never briefly running a new rule under the old master value.
  const ordered = [...changes].sort((a, b) => Number(b.key === MASTER) - Number(a.key === MASTER));
  for (const { moduleId, key, value } of ordered) {
    if (game.settings.get(moduleId, key) === value) continue;
    if (!(await write(moduleId, key, value))) continue;
    done.push({ moduleId, key, value });
    if (moduleId === MODULE_ID && key === MASTER) await writeThrough(value, { only });
  }
  if (!done.length) return done;
  log().info("rules changed", { changes: done });
  // Window settings are not rules, so they are never announced.
  const announce = done.filter(c => c.moduleId !== MODULE_ID || c.key === MASTER);
  if (announce.length && hubValue("chatNotice")) {
    try {
      await postNotice(announce.map(c => ({ ...c, ...describe(c) })), { whisper });
    } catch (err) {
      log().error("chat notice failed", err, { changes: announce });
    }
  }
  return done;
}
