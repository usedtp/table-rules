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
  Object.assign(env, { defs: new Map(), writes: [], cards: [], hookCalls: [], failKey: null, registered: [] });

  // KIT-GAP: user.isSelf.
  for (const u of game.users.contents) Object.defineProperty(u, "isSelf", { get() { return game.user === u; } });

  // KIT-GAP: setting definitions (game.settings.settings), registerMenu, and a write that fails on demand.
  const s = game.settings;
  const { register, set } = s;
  s.settings = env.defs;
  s.register = (m, k, d = {}) => { env.defs.set(`${m}.${k}`, d); register(m, k, d); };
  s.registerMenu = (m, k, d) => env.defs.set(`menu:${m}.${k}`, d);
  s.set = async (m, k, v) => {
    if (`${m}.${k}` === env.failKey) throw new Error("write refused");
    env.writes.push(`${m}.${k}=${v}`);
    return set(m, k, v);
  };
  // KIT-GAP: game.settings.storage (the self-test removes its pretend settings from world storage).
  s.storage = { get: () => ({ getSetting: () => null }) };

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
