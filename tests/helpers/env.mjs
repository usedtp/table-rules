// Foundry globals for table-rules Node tests: the shared usedtp test kit plus the few things the kit leaves out
// (setting definitions, menus, ChatMessage, ApplicationV2, isSelf, the hook log and a failing write).
import { installFoundry } from "usedtp-logger/test-kit";

export function setup() {
  const env = installFoundry({
    users: [{ id: "gm", name: "GM", isGM: true }, { id: "p1", name: "Player" }],
    modules: {
      "table-rules": { id: "table-rules", active: true },
      wm: { id: "wm", active: true, version: "2.10.0" },
      lc: { id: "lc", active: true, version: "1.4.0" }
    }
  });
  Object.assign(env, { defs: new Map(), writes: [], cards: [], hookCalls: [], failKey: null, registered: [] });

  for (const u of game.users.contents) Object.defineProperty(u, "isSelf", { get() { return game.user === u; } });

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

  const logger = game.modules.get("usedtp-logger").api;
  const reg = logger.register;
  logger.register = (id, o) => { env.registered.push([id, o]); return reg(id, o); };
  // The shipped adapter (scripts/diag.mjs, logger 1.9.0) asks UsedtpLogger.forModule.
  globalThis.UsedtpLogger = { forModule: (id, o) => logger.register(id, o) };

  const callAll = Hooks.callAll;
  Hooks.callAll = (name, ...a) => { env.hookCalls.push([name, ...a]); return callAll(name, ...a); };
  /** Run every hook registered under name, as Foundry does at init and ready. */
  env.fire = name => Promise.all([...env.hooks.values()].filter(h => h.name === name).map(h => h.fn()));

  globalThis.ChatMessage = { implementation: { create: async d => { env.cards.push(d); return d; } } };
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
