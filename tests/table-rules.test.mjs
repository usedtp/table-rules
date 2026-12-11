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
  const button = { dataset: { tableRulesReport: "unclear" }, addEventListener: (_, f) => { click = f; } };
  notice.bindNotice({ id: "m1", flags: { "table-rules": { changes: [1] } } }, { querySelectorAll: () => [button] });
  await click();
  assert.deepEqual(env.logged.at(-1), { module: "table-rules", level: "report", msg: "unclear", data: { messageId: "m1", changes: [1] } });
});

await t("players cannot save", async () => {
  reset();
  env.setUser("p1");
  assert.deepEqual(await sync.applyChanges([{ moduleId: "wm", key: "full", value: false }]), []);
  assert.deepEqual(writes, []);
});

await t("error reaches the logger when a write fails; other changes still save", async () => {
  reset();
  env.failKey = "wm.full";
  const done = await sync.applyChanges([{ moduleId: "wm", key: "full", value: false }, { moduleId: "lc", key: "dark", value: true }]);
  assert.deepEqual(done.map(c => c.key), ["dark"]);
  const e = env.at("error")[0];
  assert.equal(e.msg, "setting write failed");
  assert.equal(e.err.message, "write refused");
  assert.deepEqual(env.registered, [["table-rules", { title: "Table Rules" }]]);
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
  assert.deepEqual(Object.keys(mods["table-rules"].api), ["register", "rules", "open", "allowed", "applyChanges"]);
  assert.equal(mods["table-rules"].api.applyChanges, sync.applyChanges);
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
});


t("module.json: download points at this version's zip (TR-11)", async () => {
  const { readFile } = await import("node:fs/promises");
  const m = JSON.parse(await readFile(new URL("../module.json", import.meta.url), "utf8"));
  assert.ok(m.download.endsWith(`/releases/download/${m.version}/module.zip`), m.download);
});
