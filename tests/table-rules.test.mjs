import assert from "node:assert/strict";

/* Mock Foundry */
const calls = [];
const logger = {
  debug: (m, d) => calls.push(["debug", m, d]), info: (m, d) => calls.push(["info", m, d]),
  warn: (m, d) => calls.push(["warn", m, d]), error: (m, e, d) => calls.push(["error", m, e, d]),
  unclear() {}, report: async () => "logged", openReport: (c, ctx) => calls.push(["openReport", c, ctx]),
  async guard(label, fn) { try { return await fn(); } catch (err) { this.error(`${label} failed`, err); return undefined; } }
};
let registered = null;
const defs = new Map(), vals = new Map(), writes = [], hooks = [], cards = [], hookFns = {};
let failKey = null, activeSelf = true;
const mods = {
  "usedtp-logger": { active: true, api: { register: (id, o) => { registered = [id, o]; return logger; } } },
  "table-rules": { active: true }, wm: { active: true, version: "2.10.0" }, lc: { active: true, version: "1.4.0" }
};
globalThis.game = {
  user: { id: "gm", isGM: true }, users: { get activeGM() { return { isSelf: activeSelf }; } },
  modules: { get: id => mods[id] },
  i18n: { localize: k => k },
  settings: {
    settings: defs,
    register: (m, k, d) => { defs.set(`${m}.${k}`, d); if (!vals.has(`${m}.${k}`)) vals.set(`${m}.${k}`, d.default); },
    registerMenu: (m, k, d) => { defs.set(`menu:${m}.${k}`, d); },
    get: (m, k) => vals.get(`${m}.${k}`),
    set: async (m, k, v) => { if (`${m}.${k}` === failKey) throw new Error("write refused"); writes.push(`${m}.${k}=${v}`); vals.set(`${m}.${k}`, v); }
  }
};
globalThis.Hooks = {
  callAll: (n, d) => hooks.push([n, d]),
  once: (n, f) => (hookFns[n] ??= []).push(f), on: (n, f) => (hookFns[n] ??= []).push(f)
};
globalThis.ChatMessage = { implementation: { create: async d => { cards.push(d); return d; } } };
globalThis.ui = { notifications: { warn() {}, error() {} } };
globalThis.foundry = { applications: { api: { ApplicationV2: class { render() { return this; } } } } };

const settings = await import("../scripts/settings.mjs");
const registry = await import("../scripts/registry.mjs");
const sync = await import("../scripts/sync.mjs");
const app = await import("../scripts/app.mjs");
const notice = await import("../scripts/notice.mjs");

let n = 0;
const t = async (name, fn) => { try { await fn(); n++; } catch (err) { process.exitCode = 1; console.log("FAIL", name, err.message); } };
const reset = () => { writes.length = hooks.length = cards.length = calls.length = 0; failKey = null; activeSelf = true; game.user.isGM = true; };

settings.registerSettings();
for (const [m, k, v] of [["wm", "homebrew", false], ["wm", "full", false], ["wm", "npc", "off"], ["lc", "allowHomebrew", false], ["lc", "dark", false]]) {
  game.settings.register(m, k, { scope: "world", default: v });
}
const wmDef = {
  title: "WM", allowKey: "homebrew",
  rules: [
    { key: "full", label: "Full push", hint: "Hint.", phb: "PHB: up to 10 ft." },
    { key: "npc", type: "choice", label: "NPCs", choices: { off: "Off", all: "All NPCs" } }
  ]
};

await t("hub settings: master off, read view, notice off, none on the settings page", () => {
  assert.equal(settings.allowed(), false);
  assert.equal(settings.hubValue("playerView"), "read");
  assert.equal(settings.hubValue("chatNotice"), false);
  for (const k of ["allowHouseRules", "playerView", "chatNotice"]) assert.equal(defs.get(`table-rules.${k}`).config, false);
});

await t("registry: good keys listed with values; missing key warns and is skipped", () => {
  reset();
  const r = registry.register("wm", { ...wmDef, rules: [...wmDef.rules, { key: "nope" }] });
  assert.deepEqual(r, { registered: true, skipped: ["nope"] });
  assert.equal(calls.filter(c => c[0] === "warn").length, 1);
  const [m] = registry.rules();
  assert.deepEqual(m.rules.map(x => [x.key, x.type, x.value]), [["full", "boolean", false], ["npc", "choice", "off"]]);
  assert.equal(m.version, "2.10.0");
});

await t("registry: missing allow key keeps the module out", () => {
  reset();
  assert.equal(registry.register("lc", { title: "LC", allowKey: "nope", rules: [] }).registered, false);
  assert.equal(registry.rules().some(m => m.moduleId === "lc"), false);
});

await t("registry: registering twice replaces; modules sort by title", () => {
  registry.register("wm", wmDef);
  registry.register("wm", wmDef);
  registry.register("lc", { title: "Light", allowKey: "allowHomebrew", rules: [{ key: "dark", label: "Goes dark" }] });
  assert.deepEqual(registry.rules().map(m => m.title), ["Light", "WM"]);
});

await t("write-through: master on and off reaches every allow key and fires the hook", async () => {
  reset();
  await sync.applyChanges([{ moduleId: "table-rules", key: "allowHouseRules", value: true }]);
  assert.equal(vals.get("wm.homebrew"), true);
  assert.equal(vals.get("lc.allowHomebrew"), true);
  assert.equal(hooks.filter(h => h[0] === "tableRules.changed").length, 3);
  await sync.applyChanges([{ moduleId: "table-rules", key: "allowHouseRules", value: false }]);
  assert.equal(vals.get("wm.homebrew"), false);
  assert.equal(vals.get("lc.allowHomebrew"), false);
});

await t("write-through keeps rule values", async () => {
  vals.set("wm.full", true);
  await sync.writeThrough(false);
  assert.equal(vals.get("wm.full"), true);
  vals.set("wm.full", false);
});

await t("write-through: `only` leaves other modules alone", async () => {
  reset();
  await sync.writeThrough(true, { only: ["lc"] });
  assert.deepEqual(writes, ["lc.allowHomebrew=true"]);
  vals.set("lc.allowHomebrew", false);
});

await t("save writes only changed keys and logs them once", async () => {
  reset();
  await sync.applyChanges([{ moduleId: "wm", key: "full", value: false }, { moduleId: "wm", key: "npc", value: "all" }]);
  assert.deepEqual(writes, ["wm.npc=all"]);
  assert.equal(calls.filter(c => c[0] === "info" && c[1] === "rules changed").length, 1);
  assert.equal(cards.length, 0, "no notice while off");
});

await t("reconcile: active GM sets a differing key to the master and warns naming the module", async () => {
  reset();
  vals.set("wm.homebrew", true);
  assert.deepEqual(await sync.reconcile(), ["wm"]);
  assert.equal(vals.get("wm.homebrew"), false);
  assert.match(calls.find(c => c[0] === "warn")[1], /^WM:/);
});

await t("reconcile: does nothing when not the active GM", async () => {
  reset();
  activeSelf = false;
  vals.set("wm.homebrew", true);
  assert.deepEqual(await sync.reconcile(), []);
  assert.deepEqual(writes, []);
  vals.set("wm.homebrew", false);
});

await t("chat notice: one public card per Save listing each change, window settings left out", async () => {
  reset();
  vals.set("wm.npc", "off");
  await sync.applyChanges([
    { moduleId: "table-rules", key: "chatNotice", value: true },
    { moduleId: "wm", key: "full", value: true },
    { moduleId: "wm", key: "npc", value: "all" }
  ]);
  assert.equal(cards.length, 1);
  assert.equal(cards[0].whisper, undefined);
  assert.match(cards[0].content, /Full push: TABLERULES.on/);
  assert.match(cards[0].content, /NPCs: All NPCs/);
  assert.doesNotMatch(cards[0].content, /chatNotice/);
  assert.equal(cards[0].flags["table-rules"].changes.length, 2);
});

await t("chat notice buttons open a report with the message id and changes", async () => {
  reset();
  let click;
  const button = { dataset: { tableRulesReport: "unclear" }, addEventListener: (_, f) => { click = f; } };
  notice.bindNotice({ id: "m1", flags: { "table-rules": { changes: [1] } } }, { querySelectorAll: () => [button] });
  await click();
  assert.deepEqual(calls.at(-1), ["openReport", "unclear", { messageId: "m1", changes: [1] }]);
});

await t("players cannot save", async () => {
  reset();
  game.user.isGM = false;
  assert.deepEqual(await sync.applyChanges([{ moduleId: "wm", key: "full", value: false }]), []);
  assert.deepEqual(writes, []);
});

await t("error reaches the logger when a write fails; other changes still save", async () => {
  reset();
  failKey = "wm.full";
  const done = await sync.applyChanges([{ moduleId: "wm", key: "full", value: false }, { moduleId: "lc", key: "dark", value: true }]);
  assert.deepEqual(done.map(c => c.key), ["dark"]);
  const e = calls.find(c => c[0] === "error");
  assert.equal(e[1], "setting write failed");
  assert.equal(e[2].message, "write refused");
  assert.deepEqual(registered, ["table-rules", { title: "Table Rules" }]);
});

await t("window: GM rows disabled while the master is off, enabled when on", () => {
  reset();
  let html = app.windowHTML(app.viewModel());
  assert.match(html, /name="rule:wm:full"[^>]* disabled/);
  assert.match(html, /name="playerView"/);
  assert.match(html, /type="submit"/);
  vals.set("table-rules.allowHouseRules", true);
  html = app.windowHTML(app.viewModel());
  assert.doesNotMatch(html, /name="rule:wm:full"[^>]* disabled/);
  vals.set("table-rules.allowHouseRules", false);
});

await t("window: player read view has no inputs, no Save; GM only shows just the notice", () => {
  game.user.isGM = false;
  let html = app.windowHTML(app.viewModel());
  assert.doesNotMatch(html, /<input|<select|type="submit"|windowSettings/);
  assert.match(html, /TABLERULES.master/);
  assert.match(html, /All NPCs/);
  vals.set("table-rules.playerView", "gm");
  html = app.windowHTML(app.viewModel());
  assert.equal(html, '<p class="table-rules-private">TABLERULES.private</p>');
  vals.set("table-rules.playerView", "read");
  game.user.isGM = true;
});

await t("form: only touched controls are read; rule rows ignored while the master is off", () => {
  const el = (name, was, value) => typeof value === "boolean"
    ? { name, type: "checkbox", checked: value, dataset: { was: String(was) } }
    : { name, type: "select-one", value, dataset: { was } };
  const form = (master, others) => {
    const m = el("master", false, master);
    return { querySelector: () => m, querySelectorAll: () => [m, ...others] };
  };
  const others = [el("chatNotice", false, true), el("playerView", "read", "read"), el("rule:wm:full", false, true)];
  assert.deepEqual(app.readForm(form(false, others)), [{ moduleId: "table-rules", key: "chatNotice", value: true }]);
  assert.deepEqual(app.readForm(form(true, others)).map(c => c.key), ["allowHouseRules", "chatNotice", "full"]);
});

await t("main: api at init, menu open to players, reconcile on ready", async () => {
  reset();
  await import("../scripts/main.mjs");
  await Promise.all(hookFns.init.map(f => f()));
  assert.deepEqual(Object.keys(mods["table-rules"].api), ["register", "rules", "open", "allowed", "applyChanges"]);
  assert.equal(mods["table-rules"].api.applyChanges, sync.applyChanges);
  assert.equal(defs.get("menu:table-rules.window").restricted, false);
  vals.set("lc.allowHomebrew", true);
  await Promise.all(hookFns.ready.map(f => f()));
  assert.equal(vals.get("lc.allowHomebrew"), false);
  assert.ok(calls.some(c => c[0] === "info" && c[1] === "ready"));
});

await t("dryRunSetup (shared dry run, usedtp Logger 1.3.0) returns the suite and registers the hub settings only when missing", async () => {
  const selftest = await import("../scripts/selftest.mjs");
  defs.delete("table-rules.chatNotice");
  vals.set("table-rules.allowHouseRules", true);
  const masterDef = defs.get("table-rules.allowHouseRules");
  const setup = await selftest.dryRunSetup();
  assert.equal(setup.suite, selftest.suite);
  assert.equal(setup.title, "Table Rules");
  assert.equal(mods["table-rules"].api.applyChanges, sync.applyChanges, "the dry run's api is the branch's");
  assert.ok(defs.has("table-rules.chatNotice"), "a missing hub setting is registered for the branch");
  assert.equal(defs.get("table-rules.allowHouseRules"), masterDef, "an installed setting is not registered again");
  assert.equal(vals.get("table-rules.allowHouseRules"), true, "an installed value is left alone");
});

console.log(`table-rules: ${n} tests passed`);
process.exit(process.exitCode ? 1 : 0);
