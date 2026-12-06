import { MODULE_ID, MASTER, hubValue, registerSettings } from "./settings.mjs";
import { register, unregister, rules } from "./registry.mjs";
import { applyChanges, reconcile } from "./sync.mjs";
import { open } from "./app.mjs";

/*
 * Live self-test, run by usedtp Logger once per module version. It registers a pretend module and limits
 * every write-through and reconcile to it, so the real modules' house rules are never touched.
 */

export const TEST_ID = "table-rules-test";
const only = [TEST_ID];

function registerTestSettings() {
  for (const key of ["allow", "toggle"]) {
    if (game.settings.settings.has(`${TEST_ID}.${key}`)) continue;
    game.settings.register(TEST_ID, key, { scope: "world", config: false, type: Boolean, default: false });
  }
}

/** Remove the pretend module's stored values from the world. */
async function forgetTestValues() {
  for (const key of ["allow", "toggle"]) {
    try { await game.settings.storage.get("world").getSetting?.(`${TEST_ID}.${key}`)?.delete(); } catch (err) { /* never stored */ }
  }
}

export async function suite(t) {
  const before = Object.fromEntries([MASTER, "playerView", "chatNotice"].map(k => [k, hubValue(k)]));
  const set = (key, value) => game.settings.set(MODULE_ID, key, value);
  const allow = () => game.settings.get(TEST_ID, "allow");
  const master = value => applyChanges([{ moduleId: MODULE_ID, key: MASTER, value }], { only });
  let app = null;
  try {
    registerTestSettings();
    await set("chatNotice", false);
    await set(MASTER, false);
    await game.settings.set(TEST_ID, "allow", false);
    // A value left by an interrupted run would make the Save below a no-op.
    await game.settings.set(TEST_ID, "toggle", false);

    await t.step("register: good keys appear in rules(); a missing key is skipped", async () => {
      const result = register(TEST_ID, {
        title: "Table Rules test", allowKey: "allow",
        rules: [
          { key: "toggle", label: "Test rule", hint: "A test.", phb: "PHB: test." },
          { key: "missing", label: "Missing rule" }
        ]
      });
      t.ok(result.registered, "registered");
      t.equal(result.skipped.join(), "missing", "skipped keys");
      const mine = rules({ only })[0];
      t.equal(mine?.rules.map(r => r.key).join(), "toggle", "listed rules");
    });

    await t.step("master on writes the allow setting true; off writes it false", async () => {
      await master(true);
      t.equal(allow(), true, "allow after master on");
      await master(false);
      t.equal(allow(), false, "allow after master off");
    });

    await t.step("reconcile brings an allow setting that is out of step back to the master", async () => {
      t.ok(game.users.activeGM?.isSelf, "this browser is the active GM (reconcile runs only there)");
      await game.settings.set(TEST_ID, "allow", true);
      await reconcile({ only });
      t.equal(allow(), false, "allow after reconcile");
    });

    await t.step("window: GM sees the test section with its rows disabled while the master is off", async () => {
      app = open();
      const row = await t.waitFor(() => app.element?.querySelector(`[name="rule:${TEST_ID}:toggle"]`), { message: "test rule row" });
      t.ok(row.disabled, "row disabled");
      t.ok(app.element.querySelector('[name="master"]'), "master checkbox");
      t.ok(app.element.querySelector('[name="playerView"]'), "window settings");
      t.ok(app.element.textContent.includes("PHB: test."), "PHB line");
      await app.close();
      app = null;
    });

    await t.step("chat notice: one Save posts one card listing the change", async () => {
      await set("chatNotice", true);
      const mine = () => game.messages.contents.filter(m => m.flags?.[MODULE_ID]?.changes?.some(c => c.moduleId === TEST_ID));
      const old = new Set(mine().map(m => m.id));
      await applyChanges([{ moduleId: TEST_ID, key: "toggle", value: true }],
        { only, whisper: game.users.filter(u => u.isGM).map(u => u.id) });
      const cards = await t.waitFor(() => { const c = mine().filter(m => !old.has(m.id)); return c.length ? c : null; }, { message: "notice card" });
      t.equal(cards.length, 1, "number of cards");
      t.ok(/Test rule: /.test(cards[0].content), "card names the change");
      t.ok(cards[0].content.includes('data-table-rules-report="unclear"'), "report buttons");
      await cards[0].delete();
    });

    await t.step("api write: api.applyChanges is the same one-Save write other modules call", async () => {
      const api = game.modules.get(MODULE_ID).api;
      // Wiring (api object is main.mjs:9) is asserted in the Node test; a dry run sets it in dryRunSetup.
      t.equal(typeof api.applyChanges, "function", "api.applyChanges exists"); // asserts: scripts/main.mjs:9
      await set("chatNotice", false);
      // The chat-notice step above leaves the toggle true: start from false so exactly one change is written.
      await game.settings.set(TEST_ID, "toggle", false);
      const done = await api.applyChanges([{ moduleId: TEST_ID, key: "toggle", value: true }], { only, whisper: true });
      t.equal(done.length, 1, "number of changes written"); // asserts: scripts/sync.mjs:61 (done.push) and :75
      t.equal(game.settings.get(TEST_ID, "toggle"), true, "toggle written through the api"); // asserts: scripts/sync.mjs:60 (write)
      await game.settings.set(TEST_ID, "toggle", false);
    });
  } finally {
    try { await app?.close(); } catch (err) { /* already closed */ }
    unregister(TEST_ID);
    await forgetTestValues();
    // Restored directly: the real modules were never changed, so no write-through is wanted.
    for (const [key, value] of Object.entries(before)) await set(key, value);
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
  if (mod) mod.api = { ...mod.api, applyChanges };
  return { suite, title: "Table Rules" };
}
