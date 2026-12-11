import { log } from "./diag.mjs";
import { MODULE_ID, MASTER, allowed, hubValue } from "./settings.mjs";
import { HUB_KEYS, checkValue } from "./contract.mjs";
import { registrations } from "./registry.mjs";
import { postNotice } from "./notice.mjs";

/** Write one world setting. A failure is logged and returns false. */
export async function write(moduleId, key, value) {
  try {
    await game.settings.set(moduleId, key, value);
  } catch (err) {
    log().error("setting write failed", err, { moduleId, key, value });
    return false;
  }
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
 * Why a change may not be written, or null. Only the hub's own keys and each registered module's allow key and
 * rule keys are writable, each with a value of its type (TR-1).
 */
export function rejectReason(change) {
  if (!change || typeof change !== "object") return "not a change";
  const { moduleId, key, value } = change;
  let type, choices;
  if (moduleId === MODULE_ID) type = HUB_KEYS[key];
  else {
    const m = registrations().find(r => r.moduleId === moduleId);
    if (!m) return "module has not registered with Table Rules";
    if (key === m.allowKey) type = "boolean";
    else ({ type, choices } = m.rules.find(r => r.key === key) ?? {});
  }
  if (!type) return "not a registered rule";
  return checkValue(type, value, choices) ? null : "value is not allowed for this rule";
}

/**
 * One Save: the write the window, the self-test and api.applyChanges share. Returns { done, rejected }.
 * `only` limits write-through to some module ids (self-test). `notice` is "all" (a public card), "gm" (whispered
 * to GMs) or "none"; a card is posted only when the chatNotice setting is on, or always with `force` (self-test).
 */
export async function save(changes, { only, notice = "all", force = false } = {}) {
  const list = Array.isArray(changes) ? changes : [];
  if (!game.user.isGM) return { done: [], rejected: list.map(c => ({ ...c, reason: "only a GM can change house rules" })) };
  const done = [], rejected = [];
  const ok = [];
  for (const c of list) {
    const reason = rejectReason(c);
    if (reason) rejected.push({ ...c, reason });
    else ok.push(c);
  }
  if (rejected.length) log().warn("changes rejected", { rejected });
  // The master goes first so a module is never briefly running a new rule under the old master value.
  const ordered = ok.sort((a, b) => Number(b.key === MASTER) - Number(a.key === MASTER));
  for (const { moduleId, key, value } of ordered) {
    if (game.settings.get(moduleId, key) === value) continue;
    if (!(await write(moduleId, key, value))) continue;
    done.push({ moduleId, key, value });
    if (moduleId === MODULE_ID && key === MASTER) await writeThrough(value, { only });
  }
  if (!done.length) return { done, rejected };
  log().info("rules changed", { changes: done });
  // Window settings are not rules, so they are never announced.
  const announce = done.filter(c => c.moduleId !== MODULE_ID || c.key === MASTER);
  if (announce.length && notice !== "none" && (force || hubValue("chatNotice"))) {
    const whisper = notice === "gm" ? game.users.filter(u => u.isGM).map(u => u.id) : undefined;
    try {
      await postNotice(announce.map(c => ({ ...c, ...describe(c) })), { whisper });
    } catch (err) {
      log().error("chat notice failed", err, { changes: announce });
    }
  }
  return { done, rejected };
}

/**
 * Public api: one Save from another module or a macro. GM only. `notice` is "all" (default), "gm" or "none".
 * Returns { done, rejected }; each rejected change carries a reason. `whisper` (pre-0.3.0) means notice "gm".
 */
export function applyChanges(changes, { notice, whisper } = {}) {
  const n = ["all", "gm", "none"].includes(notice) ? notice : whisper ? "gm" : "all";
  return save(changes, { notice: n });
}

/** Public api: turn the master switch on or off, writing every registered module's allow key with it. */
export function setAllowed(value, { notice } = {}) {
  return applyChanges([{ moduleId: MODULE_ID, key: MASTER, value: !!value }], { notice });
}
