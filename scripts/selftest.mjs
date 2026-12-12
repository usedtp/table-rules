import { MODULE_ID, allowed, registerSettings } from "./settings.mjs";
import { register, unregister, rules } from "./registry.mjs";
import { save, reconcile, writeThrough } from "./sync.mjs";
import { appClass } from "./app.mjs";
import { ruleInput } from "./contract.mjs";
import { api } from "./api.mjs";
import { presetChanges } from "./presets.mjs";

/*
 * Live self-test, run by usedtp Logger once per module version. It registers a pretend module and limits every
 * write-through and reconcile to it. It never writes the hub's own settings (master, player view, chat notice), so a
 * run cut short by a reload or crash cannot change the world's house rules (TR-2).
 */

export const TEST_ID = "table-rules-test";
export const TEST_WINDOW_ID = "table-rules-selftest";
const only = [TEST_ID];
const KEYS = ["allow", "toggle", "easy"];

function registerTestSettings() {
  for (const key of KEYS) {
    if (game.settings.settings.has(`${TEST_ID}.${key}`)) continue;
    game.settings.register(TEST_ID, key, { scope: "world", config: false, type: Boolean, default: false });
  }
}

/** Remove the pretend module's stored values from the world. */
async function forgetTestValues() {
  for (const key of KEYS) {
    try { await game.settings.storage.get("world").getSetting?.(`${TEST_ID}.${key}`)?.delete(); } catch { /* never stored */ }
  }
}

export async function suite(t) {
  const allow = () => game.settings.get(TEST_ID, "allow");
  let app = null;
  try {
    registerTestSettings();
    await game.settings.set(TEST_ID, "allow", false);
    // A value left by an interrupted run would make the Save below a no-op.
    await game.settings.set(TEST_ID, "toggle", false);

    await t.step("register: good keys appear in rules(); a missing key is skipped", async () => {
      const result = register(TEST_ID, {
        title: "Table Rules test", allowKey: "allow",
        rules: [
          { key: "toggle", label: "Test rule", hint: "A test.", phb: "PHB: test." },
          { key: "easy", label: "Easy rule", presets: { newPlayers: true } },
          { key: "missing", label: "Missing rule" }
        ]
      });
      t.ok(result.registered, "registered");
      t.equal(result.skipped.join(), "missing", "skipped keys");
      const mine = rules({ only })[0];
      t.equal(mine?.rules.map(r => r.key).join(), "toggle,easy", "listed rules");
    });

    await t.step("write-through: master on writes the allow setting true; off writes it false", async () => {
      await writeThrough(true, { only });
      t.equal(allow(), true, "allow after master on");
      await writeThrough(false, { only });
      t.equal(allow(), false, "allow after master off");
    });

    await t.step("reconcile brings an allow setting that is out of step back to the master", async () => {
      t.ok(game.users.activeGM?.isSelf, "this browser is the active GM (reconcile runs only there)");
      await game.settings.set(TEST_ID, "allow", !allowed());
      await reconcile({ only });
      t.equal(allow(), allowed(), "allow after reconcile");
    });

    await t.step("window: a test copy shows the test section, rows disabled only while the master is off", async () => {
      // Its own id, so the GM's open Table Rules window is left alone (TR-8).
      app = new (appClass())({ id: TEST_WINDOW_ID });
      app.render({ force: true });
      const row = await t.waitFor(() => app.element?.querySelector(ruleInput(TEST_ID, "toggle")), { message: "test rule row" });
      t.equal(row.disabled, !allowed(), "row disabled matches the master");
      t.ok(app.element.querySelector('[name="master"]'), "master checkbox");
      t.ok(app.element.querySelector('[name="playerView"]'), "window settings");
      t.ok(app.element.textContent.includes("PHB: test."), "PHB line");
      await app.close();
      app = null;
    });

    await t.step("chat notice: one Save posts one card, whispered to GMs, listing the change", async () => {
      const mine = () => game.messages.contents.filter(m => m.flags?.[MODULE_ID]?.changes?.some(c => c.moduleId === TEST_ID));
      const old = new Set(mine().map(m => m.id));
      // force posts the card without turning on the world's chat notice setting.
      await save([{ moduleId: TEST_ID, key: "toggle", value: true }], { only, notice: "gm", force: true });
      const cards = await t.waitFor(() => { const c = mine().filter(m => !old.has(m.id)); return c.length ? c : null; }, { message: "notice card" });
      t.equal(cards.length, 1, "number of cards");
      t.ok(cards[0].whisper?.length > 0, "whispered, not public");
      t.ok(/Test rule: /.test(cards[0].content), "card names the change");
      t.ok(cards[0].content.includes('data-table-rules-report="unclear"'), "report buttons");
      await cards[0].delete();
    });

    await t.step("presets: New players sets each rule to the module's own value, else the setting's default", async () => {
      // Only the pretend module's rules are written; the master is left alone (TR-2).
      await game.settings.set(TEST_ID, "toggle", true);
      await game.settings.set(TEST_ID, "easy", false);
      const mine = rules({ only })[0];
      t.equal(mine?.rules.find(r => r.key === "toggle")?.default, false, "rule default read from Foundry's setting");
      const changes = presetChanges("newPlayers").filter(c => c.moduleId === TEST_ID);
      t.equal(changes.map(c => `${c.key}=${c.value}`).join(), "toggle=false,easy=true", "new-player values");
      await save(changes, { only, notice: "none" });
      t.equal(game.settings.get(TEST_ID, "toggle"), false, "toggle back to its default");
      t.equal(game.settings.get(TEST_ID, "easy"), true, "easy at the module's value");
      t.equal(presetChanges("strict").map(c => `${c.moduleId}.${c.key}=${c.value}`).join(), `${MODULE_ID}.allowHouseRules=false`, "strict turns only the master off");
    });

    await t.step("api write: api.applyChanges is the same one-Save write other modules call", async () => {
      const api = game.modules.get(MODULE_ID).api;
      // Wiring (api.mjs) is asserted in the Node test; a dry run sets it in dryRunSetup.
      t.equal(typeof api.applyChanges, "function", "api.applyChanges exists");
      // The chat-notice step above leaves the toggle true: start from false so exactly one change is written.
      await game.settings.set(TEST_ID, "toggle", false);
      const { done, rejected } = await api.applyChanges([{ moduleId: TEST_ID, key: "toggle", value: true }, { moduleId: TEST_ID, key: "nope", value: true }], { notice: "none" });
      t.equal(done.length, 1, "number of changes written");
      t.equal(rejected.length, 1, "unregistered key rejected");
      t.equal(game.settings.get(TEST_ID, "toggle"), true, "toggle written through the api");
    });
  } finally {
    try { await app?.close(); } catch { /* already closed */ }
    unregister(TEST_ID);
    await forgetTestValues();
  }
}

/**
 * How usedtp Logger's shared dry run (UsedtpLogger.selfTest.dryRun) runs this branch before it is installed.
 * The hub settings are registered only where the installed copy has not, so installed values are kept.
 */
export async function dryRunSetup() {
  registerSettings();
  // The branch's api, so the live step tests this commit and not the installed copy.
  const mod = game.modules.get(MODULE_ID);
  if (mod) mod.api = api;
  return { suite, title: "Table Rules" };
}
