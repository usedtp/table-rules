// Foundry globals for table-rules Node tests: the shared usedtp test kit v2 (installWorld: chat messages, hooks that
// run like Foundry's, UsedtpLogger.forModule) plus what the kit still leaves out, each marked KIT-GAP.
import { installWorld } from "usedtp-logger/test-kit";

export function setup() {
  const env = installWorld({
    users: [{ id: "gm", name: "GM", isGM: true }, { id: "p1", name: "Player" }],
    modules: {
      "table-rules": { id: "table-rules", active: true },
      wm: { id: "wm", active: true, version: "2.10.0" },
      lc: { id: "lc", active: true, version: "1.4.0" }
    }
  });
  Object.assign(env, { writes: [], cards: [], hookCalls: [], failKey: null, registered: [] });

  // Setting definitions are the kit's (game.settings.settings, menus); count writes and refuse one on demand.
  const s = game.settings;
  env.defs = s.settings;
  const { set } = s;
  s.set = async (m, k, v) => {
    if (`${m}.${k}` === env.failKey) throw new Error("write refused");
    env.writes.push(`${m}.${k}=${v}`);
    return set(m, k, v);
  };

  // The shipped adapter (scripts/diag.mjs) asks UsedtpLogger.forModule; the kit puts it there. Count the calls.
  const logger = globalThis.UsedtpLogger;
  const forModule = logger.forModule;
  logger.forModule = (id, o) => { env.registered.push([id, o]); return forModule(id, o); };

  const callAll = Hooks.callAll;
  Hooks.callAll = (name, ...a) => { env.hookCalls.push([name, ...a]); return callAll(name, ...a); };
  /** Run every hook registered under name, as Foundry does at init and ready. */
  env.fire = name => Promise.all([...env.hooks.values()].filter(h => h.name === name).map(h => h.fn()));

  // Chat cards are the kit's ChatMessage documents; env.cards lists the data of each card created since reset().
  Hooks.on("createChatMessage", m => { env.cards.push(m.toObject()); });

  // KIT-GAP: ApplicationV2.
  foundry.applications.api = { ApplicationV2: class { render() { return this; } } };

  env.reset = () => {
    for (const k of ["writes", "cards", "hookCalls", "logged", "notes"]) env[k].length = 0;
    env.failKey = null;
    env.setUser("gm");
  };
  /** Log entries at one level, as [msg, err-or-data, data]. */
  env.at = level => env.logged.filter(e => e.level === level);
  return env;
}
