import { HUB_ID, MASTER } from "./contract.mjs";

export { MASTER };
export const MODULE_ID = HUB_ID;

/** The hub's own settings. They are edited in the Table Rules window, not on the settings page. */
export function registerSettings() {
  const reg = (key, data) => {
    if (game.settings.settings?.has?.(`${MODULE_ID}.${key}`)) return;
    game.settings.register(MODULE_ID, key, { scope: "world", config: false, ...data });
  };
  reg(MASTER, { type: Boolean, default: false });
  reg("playerView", { type: String, default: "read", choices: { read: "TABLERULES.playerView.read", gm: "TABLERULES.playerView.gm" } });
  reg("chatNotice", { type: Boolean, default: false });
}

export const hubValue = key => game.settings.get(MODULE_ID, key);

/** The master "Allow house rules" value. */
export const allowed = () => !!hubValue(MASTER);
