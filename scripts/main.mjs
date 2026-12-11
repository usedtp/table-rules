import { log } from "./diag.mjs";
import { MODULE_ID, registerSettings } from "./settings.mjs";
import { reconcile } from "./sync.mjs";
import { bindNotice } from "./notice.mjs";
import { appClass } from "./app.mjs";
import { api } from "./api.mjs";
import { suite } from "./selftest.mjs";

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
