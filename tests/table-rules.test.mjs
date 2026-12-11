import assert from "node:assert/strict";
import { test } from "node:test";
import { setup } from "./helpers/env.mjs";

const env = setup();
const mods = { "table-rules": game.modules.get("table-rules") };

const settings = await import("../scripts/settings.mjs");
const registry = await import("../scripts/registry.mjs");
const sync = await import("../scripts/sync.mjs");
const app = await import("../scripts/app.mjs");
const notice = await import("../scripts/notice.mjs");

const { writes, cards, hookCalls: hooks, defs } = env;
const vals = { get: k => env.store.get(k), set: (k, v) => env.store.set(k, v) };
const reset = env.reset;
const t = test;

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
  assert.equal(env.at("warn").length, 1);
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

await t("write-through: master on and off reaches every allow key; no local-only hook (TR-7)", async () => {
  reset();
  await sync.applyChanges([{ moduleId: "table-rules", key: "allowHouseRules", value: true }]);
  assert.equal(vals.get("wm.homebrew"), true);
  assert.equal(vals.get("lc.allowHomebrew"), true);
  assert.equal(hooks.filter(h => h[0] === "tableRules.changed").length, 0);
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
  assert.equal(env.at("info").filter(e => e.msg === "rules changed").length, 1);
  assert.equal(cards.length, 0, "no notice while off");
});

await t("reconcile: active GM sets a differing key to the master and warns naming the module", async () => {
  reset();
  vals.set("wm.homebrew", true);
  assert.deepEqual(await sync.reconcile(), ["wm"]);
  assert.equal(vals.get("wm.homebrew"), false);
  assert.match(env.at("warn")[0].msg, /^WM:/);
});

await t("reconcile: does nothing when not the active GM", async () => {
  reset();
  env.setUser("p1");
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
  const button = { dataset: { tableRulesReport: "unclear" }, addEventListener: (_, f) => { click = f; }, remove() {} };
  const msg = { id: "m1", author: game.users.get("gm"), flags: { "table-rules": { changes: [1] } } };
  game.messages.get = id => (id === "m1" ? msg : null);
  notice.bindNotice(msg, { querySelectorAll: () => [button] });
  await click();
  assert.deepEqual(env.logged.at(-1), { module: "table-rules", level: "report", msg: "unclear", data: { messageId: "m1", changes: [1] } });
});

await t("chat notice from a player: buttons removed, nothing bound (TR-5)", () => {
  reset();
  let bound = false, removed = 0;
  const button = { dataset: { tableRulesReport: "error" }, addEventListener: () => { bound = true; }, remove() { removed++; } };
  notice.bindNotice({ id: "m2", author: game.users.get("p1"), flags: { "table-rules": { changes: [{ label: "Fake" }] } } }, { querySelectorAll: () => [button] });
  assert.equal(bound, false);
  assert.equal(removed, 1);
  assert.equal(notice.trustedChanges({ author: null, flags: { "table-rules": { changes: [] } } }), null);
});

await t("chat notice: changes are read again at click time; a deleted card reports nothing (TR-5)", async () => {
  reset();
  let click;
  const button = { dataset: { tableRulesReport: "error" }, addEventListener: (_, f) => { click = f; }, remove() {} };
  notice.bindNotice({ id: "m3", author: game.users.get("gm"), flags: { "table-rules": { changes: [1] } } }, { querySelectorAll: () => [button] });
  game.messages.get = () => null;
  await click();
  assert.equal(env.logged.filter(e => e.level === "report").length, 0);
});

await t("players cannot save", async () => {
  reset();
  env.setUser("p1");
  const r = await sync.applyChanges([{ moduleId: "wm", key: "full", value: false }]);
  assert.deepEqual(r.done, []);
  assert.equal(r.rejected.length, 1);
  assert.deepEqual(writes, []);
});

await t("error reaches the logger when a write fails; other changes still save", async () => {
  reset();
  env.failKey = "wm.full";
  const done = await sync.applyChanges([{ moduleId: "wm", key: "full", value: false }, { moduleId: "lc", key: "dark", value: true }]);
  assert.deepEqual(done.done.map(c => c.key), ["dark"]);
  const e = env.at("error")[0];
  assert.equal(e.msg, "setting write failed");
  assert.equal(e.err.message, "write refused");
  assert.ok(env.registered.length && env.registered.every(([id, o]) => id === "table-rules" && o.title === "Table Rules"), "logs through the shipped adapter");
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
  env.setUser("p1");
  let html = app.windowHTML(app.viewModel());
  assert.doesNotMatch(html, /<input|<select|type="submit"|windowSettings/);
  assert.match(html, /TABLERULES.master/);
  assert.match(html, /All NPCs/);
  vals.set("table-rules.playerView", "gm");
  html = app.windowHTML(app.viewModel());
  assert.equal(html, '<p class="table-rules-private">TABLERULES.private</p>');
  vals.set("table-rules.playerView", "read");
  env.setUser("gm");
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
  await env.fire("init");
  assert.deepEqual(Object.keys(mods["table-rules"].api), ["contract", "MASTER", "WINDOW_ID", "ruleInput", "check", "register", "rules", "open", "allowed", "applyChanges", "setAllowed"]);
  assert.equal(mods["table-rules"].api.applyChanges, sync.applyChanges);
  assert.ok(Object.isFrozen(mods["table-rules"].api), "consumers cannot replace api functions");
  assert.equal(defs.get("menu:table-rules.window").restricted, false);
  vals.set("lc.allowHomebrew", true);
  await env.fire("ready");
  assert.equal(vals.get("lc.allowHomebrew"), false);
  assert.ok(env.at("info").some(e => e.msg === "ready"));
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
  vals.set("table-rules.allowHouseRules", false);
});


t("module.json: download points at this version's zip (TR-11)", async () => {
  const { readFile } = await import("node:fs/promises");
  const m = JSON.parse(await readFile(new URL("../module.json", import.meta.url), "utf8"));
  assert.ok(m.download.endsWith(`/releases/download/${m.version}/module.zip`), m.download);
});

const contract = await import("../scripts/contract.mjs");

t("contract: check() runs the registry's shape checks without Foundry (TR-3)", () => {
  assert.deepEqual(contract.check(wmDef), { ok: true, problems: [] });
  const bad = contract.check({ rules: [{ key: "a", type: "slider" }, { key: "b", type: "choice", choices: {} }, { label: "no key" }] });
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.problems.map(p => p[0]), [null, "a", "b", null]);
  assert.equal(contract.CONTRACT, 1);
  assert.equal(contract.MASTER, settings.MASTER);
});

t("contract: registry skips what check() reports", () => {
  reset();
  const r = registry.register("lc", { title: "Light", allowKey: "allowHomebrew", rules: [{ key: "dark", type: "slider" }, { key: "dark", label: "Goes dark" }] });
  assert.deepEqual(r.skipped, ["dark"]);
  assert.match(env.at("warn")[0].msg, /unknown rule type/);
  assert.equal(registry.register("lc", { allowKey: "allowHomebrew", rules: "dark" }).registered, true, "rules that are not a list are ignored, not thrown on");
  registry.register("lc", { title: "Light", allowKey: "allowHomebrew", rules: [{ key: "dark", label: "Goes dark" }] });
});

t("contract: ruleInput selects the rule's control in the window", () => {
  const html = app.windowHTML(app.viewModel());
  const sel = contract.ruleInput("wm", "npc");
  const name = sel.match(/^\[name="(.+)"\]$/)[1];
  assert.ok(html.includes(`name="${name}"`), sel);
});

t("applyChanges: unregistered keys and wrong values are rejected with a reason, the rest saved (TR-1)", async () => {
  reset();
  vals.set("wm.npc", "off");
  const r = await sync.applyChanges([
    { moduleId: "core", key: "noCanvas", value: true },
    { moduleId: "wm", key: "nope", value: true },
    { moduleId: "wm", key: "full", value: "yes" },
    { moduleId: "wm", key: "npc", value: "bogus" },
    { moduleId: "table-rules", key: "playerView", value: "everyone" },
    null,
    { moduleId: "wm", key: "npc", value: "all" }
  ]);
  assert.deepEqual(r.done, [{ moduleId: "wm", key: "npc", value: "all" }]);
  assert.equal(r.rejected.length, 6);
  assert.ok(r.rejected.every(c => typeof c.reason === "string"));
  assert.deepEqual(writes, ["wm.npc=all"]);
  assert.equal(env.at("warn").filter(e => e.msg === "changes rejected").length, 1);
  vals.set("wm.npc", "off");
});

t("applyChanges: the master goes first even when it is last in the input", async () => {
  reset();
  await sync.applyChanges([{ moduleId: "wm", key: "full", value: true }, { moduleId: "table-rules", key: "allowHouseRules", value: true }]);
  assert.equal(writes[0], "table-rules.allowHouseRules=true");
  await sync.setAllowed(false);
  vals.set("wm.full", false);
});

t("setAllowed writes the master through to every allow key", async () => {
  reset();
  const r = await sync.setAllowed(true);
  assert.deepEqual(r.done.map(c => c.key), ["allowHouseRules"]);
  assert.equal(vals.get("wm.homebrew"), true);
  assert.equal(vals.get("lc.allowHomebrew"), true);
  await sync.setAllowed(false);
  assert.equal(vals.get("wm.homebrew"), false);
});

t("applyChanges notice: gm whispers to GMs, none posts nothing, pre-0.3.0 whisper: true means gm", async () => {
  vals.set("table-rules.chatNotice", true);
  reset();
  await sync.applyChanges([{ moduleId: "wm", key: "full", value: true }], { notice: "gm" });
  assert.deepEqual(cards[0].whisper, ["gm"]);
  await sync.applyChanges([{ moduleId: "wm", key: "full", value: false }], { notice: "none" });
  assert.equal(cards.length, 1);
  await sync.applyChanges([{ moduleId: "wm", key: "full", value: true }], { whisper: true });
  assert.deepEqual(cards[1].whisper, ["gm"]);
  await sync.applyChanges([{ moduleId: "wm", key: "full", value: false }], { only: ["lc"] });
  assert.equal(cards[2].whisper, undefined, "only is not a public option");
  vals.set("table-rules.chatNotice", false);
});

t("self-test never writes the hub's own settings and whispers its card (TR-2, TR-8)", async () => {
  reset();
  const { suite } = await import("../scripts/selftest.mjs");
  game.settings.storage = { get: () => ({ getSetting: () => null }) };
  const messages = [];
  globalThis.ChatMessage.implementation.create = async d => {
    const m = { id: `c${messages.length}`, ...d, delete: async () => messages.splice(messages.indexOf(m), 1) };
    messages.push(m);
    return m;
  };
  game.messages.contents = messages;
  const failed = [];
  const fake = {
    async step(name, fn) { try { await fn(); } catch (err) { failed.push(`${name}: ${err.message}`); } },
    ok(v, m) { if (!v) throw new Error(m); },
    equal(a, b, m) { if (a !== b) throw new Error(`${m}: ${a} !== ${b}`); },
    async waitFor(fn, { message } = {}) { const v = fn(); if (!v) throw new Error(`waited for ${message}`); return v; }
  };
  vals.set("table-rules.allowHouseRules", true);
  await suite(fake);
  assert.deepEqual(writes.filter(w => w.startsWith("table-rules.")), [], "no hub setting written");
  assert.equal(vals.get("table-rules.allowHouseRules"), true);
  assert.equal(vals.get("table-rules.chatNotice"), false);
  // The window step needs a real DOM; every other step runs here.
  assert.deepEqual(failed.map(f => f.split(":")[0]), ["window"]);
  assert.equal(messages.length, 0, "its card is deleted");
  assert.ok(!registry.rules().some(m => m.moduleId === "table-rules-test"), "pretend module unregistered");
  vals.set("table-rules.allowHouseRules", false);
});

t("consumer text is escaped in the window and on the notice card (TR-9)", () => {
  reset();
  const bad = "<img src=x onerror=alert(1)>";
  game.settings.register("lc", "evil", { scope: "world", default: "a" });
  registry.register("lc", { title: bad, allowKey: "allowHomebrew", rules: [{ key: "evil", type: "choice", label: bad, hint: bad, phb: bad, choices: { a: bad, [bad]: "b" } }] });
  for (const html of [app.windowHTML(app.viewModel()), app.windowHTML({ ...app.viewModel(), gm: false }), notice.noticeHTML([{ label: bad, text: bad }])]) {
    assert.doesNotMatch(html, /<img/);
    assert.match(html, /&lt;img/);
  }
  registry.register("lc", { title: "Light", allowKey: "allowHomebrew", rules: [{ key: "dark", label: "Goes dark" }] });
});
