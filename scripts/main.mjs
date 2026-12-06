import { log } from "./diag.mjs";
import { MODULE_ID, registerSettings, allowed } from "./settings.mjs";
import { register, rules } from "./registry.mjs";
import { applyChanges, reconcile } from "./sync.mjs";
import { bindNotice } from "./notice.mjs";
import { appClass, open } from "./app.mjs";
import { suite } from "./selftest.mjs";

const api = { register, rules, open, allowed, applyChanges };

// Modules register their rules in "setup", so the api must exist at "init".
Hooks.once("init", () => log().guard("init", () => {
  game.modules.get(MODULE_ID).api = api;
  registerSettings();
  game.settings.registerMenu(MODULE_ID, "window", {
    name: "TABLERULES.title", label: "TABLERULES.menuLabel", hint: "TABLERULES.menuHint",
    icon: "fa-solid fa-scale-balanced", type: appClass(), restricted: false
  });
}));

Hooks.on("renderChatMessageHTML", (message, html) => {
  // Drawn synchronously by Foundry; a failure here must never break the chat card.
  try { bindNotice(message, html); } catch (err) { log().error("notice buttons failed", err, { messageId: message?.id }); }
});

Hooks.once("ready", () => {
  log().info("ready");
  try {
    (game.modules.get("usedtp-logger")?.api ?? globalThis.UsedtpLogger)?.selfTest?.register(MODULE_ID, suite, { title: "Table Rules" });
  } catch (err) {
    log().error("self-test register failed", err);
  }
  return log().guard("reconcile", () => reconcile());
});
