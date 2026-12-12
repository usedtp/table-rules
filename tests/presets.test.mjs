// One-click presets: "Strict 2024 PHB" (master off) and "New players" (master on, each rule at its new-player value).
import assert from "node:assert/strict";
import { test as t } from "node:test";
import { setup } from "./helpers/env.mjs";

const env = setup();
const settings = await import("../scripts/settings.mjs");
const registry = await import("../scripts/registry.mjs");
const contract = await import("../scripts/contract.mjs");
const presets = await import("../scripts/presets.mjs");
const app = await import("../scripts/app.mjs");

const vals = { get: k => env.store.get(k), set: (k, v) => env.store.set(k, v) };
const WM = "wm5e-auto-masteries", LC = "light-cantrip";

settings.registerSettings();
for (const [m, k, v] of [
  [WM, "homebrew", false], [WM, "pushFull", false], [WM, "pushDirection", false], [WM, "npcMasteries", "off"],
  [LC, "allowHomebrew", false], [LC, "untilDismissed", false], [LC, "allowHandoff", false], [LC, "darkOnHandChange", false],
  ["fm", "allow", false], ["fm", "mode", "plain"], ["fm", "extra", false]
]) game.settings.register(m, k, { scope: "world", default: v });

/** Fresh registrations and values: the two modules that predate presets, as they register today. */
function fresh() {
  env.reset();
  for (const id of [WM, LC, "fm"]) registry.unregister(id);
  registry.register(WM, {
    title: "WM5E", allowKey: "homebrew",
    rules: [{ key: "pushFull" }, { key: "pushDirection" }, { key: "npcMasteries", type: "choice", choices: { off: "Off", all: "All" } }]
  });
  registry.register(LC, { title: "Light", allowKey: "allowHomebrew", rules: [{ key: "untilDismissed" }, { key: "allowHandoff" }, { key: "darkOnHandChange" }] });
  for (const [k, v] of [["table-rules.allowHouseRules", false], ["table-rules.chatNotice", false], [`${WM}.homebrew`, false], [`${WM}.pushFull`, false],
    [`${WM}.pushDirection`, true], [`${WM}.npcMasteries`, "all"], [`${LC}.allowHomebrew`, false], [`${LC}.untilDismissed`, false],
    [`${LC}.allowHandoff`, false], [`${LC}.darkOnHandChange`, true]]) vals.set(k, v);
  env.writes.length = 0;
}
const value = (m, k) => vals.get(`${m}.${k}`);

t("contract: a rule's presets are checked for known presets and values of the rule's type", () => {
  assert.deepEqual(contract.checkPresets({ key: "a" }), []);
  assert.deepEqual(contract.checkPresets({ key: "a", presets: { newPlayers: true } }), []);
  assert.deepEqual(contract.checkPresets({ key: "a", presets: [] }), [[null, "presets is not an object"]]);
  assert.deepEqual(contract.checkPresets({ key: "a", presets: { strict: false } }), [["strict", 'unknown preset "strict"']]);
  assert.deepEqual(contract.checkPresets({ key: "a", type: "choice", choices: { x: "X" }, presets: { newPlayers: "y" } }),
    [["newPlayers", 'preset "newPlayers" value is not allowed for this rule']]);
  const { ok, problems } = contract.check({ allowKey: "a", rules: [{ key: "b", presets: { newPlayers: "yes" } }] });
  assert.equal(ok, false);
  assert.deepEqual(problems.map(p => p[0]), ["b"]);
});

t("registry: a bad preset value is dropped with a warning; the rule stays and keeps its default", () => {
  fresh();
  const r = registry.register("fm", { allowKey: "allow", rules: [{ key: "extra", presets: { newPlayers: "yes", nope: true } }] });
  assert.deepEqual(r, { registered: true, skipped: [] });
  assert.equal(env.at("warn").length, 2);
  const rule = registry.rules({ only: ["fm"] })[0].rules[0];
  assert.equal(rule.presets, undefined);
  assert.equal(rule.default, false);
});

t("Strict 2024 PHB turns house rules off in every module and keeps the rule choices", async () => {
  fresh();
  await presets.applyPreset("newPlayers", { notice: "none" });
  await presets.applyPreset("strict", { notice: "none" });
  assert.equal(settings.allowed(), false);
  assert.equal(value(WM, "homebrew"), false);
  assert.equal(value(LC, "allowHomebrew"), false);
  assert.equal(value(LC, "untilDismissed"), true, "kept for the next time house rules are on");
});

t("New players: house rules on; pushFull, untilDismissed and allowHandoff on; every other rule at its PHB default", async () => {
  fresh();
  const { done, rejected } = await presets.applyPreset("newPlayers", { notice: "none" });
  assert.deepEqual(rejected, []);
  assert.equal(done[0].key, "allowHouseRules", "the master goes first");
  assert.equal(settings.allowed(), true);
  assert.equal(value(WM, "homebrew"), true);
  assert.equal(value(LC, "allowHomebrew"), true);
  assert.deepEqual([value(WM, "pushFull"), value(WM, "pushDirection"), value(WM, "npcMasteries")], [true, false, "off"]);
  assert.deepEqual([value(LC, "untilDismissed"), value(LC, "allowHandoff"), value(LC, "darkOnHandChange")], [true, true, false]);
  assert.ok(env.at("info").some(e => e.msg === "preset applied: newPlayers"));
});

t("a module that registers later with its own preset values is covered; rules it gives none go to their default", async () => {
  fresh();
  registry.register("fm", {
    allowKey: "allow",
    rules: [{ key: "mode", type: "choice", choices: { plain: "Plain", easy: "Easy" }, presets: { newPlayers: "easy" } }, { key: "extra" }]
  });
  vals.set("fm.extra", true);
  await presets.applyPreset("newPlayers", { notice: "none" });
  assert.equal(value("fm", "allow"), true);
  assert.equal(value("fm", "mode"), "easy");
  assert.equal(value("fm", "extra"), false);
});

t("a module's own preset values replace the built-in list for that module", async () => {
  fresh();
  registry.register(LC, { allowKey: "allowHomebrew", rules: [{ key: "untilDismissed" }, { key: "darkOnHandChange", presets: { newPlayers: true } }] });
  await presets.applyPreset("newPlayers", { notice: "none" });
  assert.equal(value(LC, "untilDismissed"), false);
  assert.equal(value(LC, "darkOnHandChange"), true);
});

t("current preset: Strict while house rules are off, New players after it, Custom after a change by hand", async () => {
  fresh();
  assert.equal(presets.currentPreset(), "strict");
  await presets.applyPreset("newPlayers", { notice: "none" });
  assert.equal(presets.currentPreset(), "newPlayers");
  vals.set(`${WM}.pushDirection`, true);
  assert.equal(presets.currentPreset(), null);
});

t("a player cannot apply a preset; an unknown preset is refused and logged; neither writes anything", async () => {
  fresh();
  env.setUser("p1");
  const asPlayer = await presets.applyPreset("newPlayers");
  assert.equal(asPlayer.done.length, 0);
  assert.ok(asPlayer.rejected.every(r => r.reason === "only a GM can change house rules"));
  env.setUser("gm");
  const unknown = await presets.applyPreset("easyMode");
  assert.deepEqual(unknown, { done: [], rejected: [{ preset: "easyMode", reason: "unknown preset" }] });
  assert.equal(env.at("warn").length, 1);
  assert.deepEqual(env.writes, []);
});

t("a preset is one Save: one chat card listing its changes when the chat notice is on", async () => {
  fresh();
  vals.set("table-rules.chatNotice", true);
  await presets.applyPreset("newPlayers");
  assert.equal(env.cards.length, 1);
  assert.equal(env.cards[0].flags["table-rules"].changes.length, 7);
  vals.set("table-rules.chatNotice", false);
});

t("window: GM sees both preset buttons with the one in use marked; a player sees only which is in use", () => {
  fresh();
  let html = app.windowHTML(app.viewModel());
  assert.match(html, /data-preset="strict" aria-pressed="true"/);
  assert.match(html, /data-preset="newPlayers">/);
  assert.match(html, /TABLERULES.presets.current/);
  env.setUser("p1");
  html = app.windowHTML(app.viewModel());
  assert.doesNotMatch(html, /data-preset/);
  assert.match(html, /table-rules-preset-current/);
  env.setUser("gm");
});

t("window button: applies the preset and redraws; a refused preset warns the GM", async () => {
  fresh();
  let renders = 0;
  const window = { render: () => { renders++; } };
  await app.presetAction.call(window, "newPlayers");
  assert.equal(settings.allowed(), true);
  assert.equal(renders, 1);
  assert.equal(env.notes.length, 0);
  await app.presetAction.call(window, "bogus");
  assert.equal(env.notes.length, 1);
  assert.equal(renders, 2);
});
