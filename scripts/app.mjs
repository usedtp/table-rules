import { log } from "./diag.mjs";
import { MODULE_ID, MASTER, allowed, hubValue } from "./settings.mjs";
import { rules } from "./registry.mjs";
import { applyChanges } from "./sync.mjs";
import { esc } from "./notice.mjs";
import { WINDOW_ID, PRESETS } from "./contract.mjs";
import { applyPreset, currentPreset } from "./presets.mjs";

const loc = key => game.i18n.localize(`TABLERULES.${key}`);

/** What the window shows to the current user. */
export function viewModel() {
  const gm = !!game.user.isGM;
  if (!gm && hubValue("playerView") === "gm") return { private: true };
  return {
    private: false, gm, master: allowed(), playerView: hubValue("playerView"), chatNotice: !!hubValue("chatNotice"),
    preset: currentPreset(), modules: rules()
  };
}

// data-was holds the value the window opened with, so Save writes only what this person changed.
function checkbox(name, checked, disabled) {
  return `<input type="checkbox" name="${esc(name)}" data-was="${checked}"${checked ? " checked" : ""}${disabled ? " disabled" : ""}>`;
}

function select(name, value, choices, disabled) {
  const options = Object.entries(choices)
    .map(([k, label]) => `<option value="${esc(k)}"${k === value ? " selected" : ""}>${esc(label)}</option>`).join("");
  return `<select name="${esc(name)}" data-was="${esc(value)}"${disabled ? " disabled" : ""}>${options}</select>`;
}

function ruleRow(moduleId, r, vm) {
  const name = `rule:${moduleId}:${r.key}`;
  const notes = [r.hint, r.phb].filter(Boolean).map(n => `<p class="hint">${esc(n)}</p>`).join("");
  let control;
  if (!vm.gm) {
    const text = r.type === "choice" ? r.choices[r.value] ?? r.value : loc(r.value ? "on" : "off");
    control = `<label>${esc(r.label)}</label><strong class="table-rules-state">${esc(text)}</strong>`;
  } else if (r.type === "choice") {
    control = `<label>${esc(r.label)}</label>${select(name, r.value, r.choices, !vm.master)}`;
  } else {
    control = `<label>${checkbox(name, !!r.value, !vm.master)} ${esc(r.label)}</label>`;
  }
  return `<div class="table-rules-rule"><div class="table-rules-control">${control}</div>${notes}</div>`;
}

function presetsHTML(vm) {
  const name = id => loc(id ? `presets.${id}` : "presets.custom");
  const current = `<p class="table-rules-preset-current">${esc(game.i18n.format("TABLERULES.presets.current", { name: name(vm.preset) }))}</p>`;
  if (!vm.gm) return `<div class="table-rules-presets">${current}</div>`;
  const buttons = PRESETS.map(id => `<div class="table-rules-preset">`
    + `<button type="button" data-action="preset" data-preset="${esc(id)}"${vm.preset === id ? " aria-pressed=\"true\"" : ""}>${esc(name(id))}</button>`
    + `<p class="hint">${esc(loc(`presets.${id}Hint`))}</p></div>`).join("");
  return `<fieldset class="table-rules-presets"><legend>${esc(loc("presets.legend"))}</legend>${current}${buttons}`
    + `<p class="hint">${esc(loc("presets.applyHint"))}</p></fieldset>`;
}

export function windowHTML(vm) {
  if (vm.private) return `<p class="table-rules-private">${esc(loc("private"))}</p>`;
  const master = vm.gm
    ? `<label>${checkbox("master", vm.master, false)} ${esc(loc("master"))}</label>`
    : `<label>${esc(loc("master"))}</label><strong class="table-rules-state">${esc(loc(vm.master ? "on" : "off"))}</strong>`;
  const windowSettings = !vm.gm ? "" : `
    <fieldset class="table-rules-window"><legend>${esc(loc("windowSettings"))}</legend>
      <div class="table-rules-control"><label>${esc(loc("playerView.name"))}</label>${select("playerView", vm.playerView, { read: loc("playerView.read"), gm: loc("playerView.gm") }, false)}</div>
      <div class="table-rules-control"><label>${checkbox("chatNotice", vm.chatNotice, false)} ${esc(loc("chatNotice"))}</label></div>
    </fieldset>`;
  const sections = vm.modules.map(m => `
    <fieldset data-module="${esc(m.moduleId)}"><legend>${esc(m.title)}${m.version ? ` ${esc(m.version)}` : ""}</legend>
      ${m.rules.map(r => ruleRow(m.moduleId, r, vm)).join("")}
    </fieldset>`).join("") || `<p class="hint">${esc(loc("none"))}</p>`;
  const gmButtons = vm.gm
    ? `<button type="button" data-action="cancel">${esc(loc("cancel"))}</button><button type="submit">${esc(loc("save"))}</button>`
    : "";
  return `
    <div class="table-rules-body">
      <div class="table-rules-master"><div class="table-rules-control">${master}</div><p class="hint">${esc(loc("masterHint"))}</p></div>
      ${presetsHTML(vm)}
      ${windowSettings}
      ${sections}
    </div>
    <footer class="table-rules-footer"><button type="button" data-action="report">${esc(loc("report"))}</button>${gmButtons}</footer>`;
}

/**
 * The changes a GM made in the form. Rule rows are ignored while the master is off, so their values are kept.
 */
export function readForm(form) {
  const changes = [];
  const master = form.querySelector('[name="master"]');
  for (const el of form.querySelectorAll("[data-was]")) {
    const value = el.type === "checkbox" ? el.checked : el.value;
    if (String(value) === el.dataset.was) continue;
    if (el.name === "master") changes.push({ moduleId: MODULE_ID, key: MASTER, value });
    else if (el.name === "playerView" || el.name === "chatNotice") changes.push({ moduleId: MODULE_ID, key: el.name, value });
    else if (master?.checked) {
      const [, moduleId, key] = el.name.split(":");
      changes.push({ moduleId, key, value });
    }
  }
  return changes;
}

/** The window's preset button: one Save of the preset, then redraw so the window shows the new values. */
export function presetAction(preset) {
  return log().guard("preset", async () => {
    const { rejected } = await applyPreset(preset);
    if (rejected.length) ui.notifications.warn(loc("rejected"));
    return this.render({ force: true });
  });
}

let AppClass = null;

/** Built on first use, once Foundry's application classes exist. */
export function appClass() {
  if (AppClass) return AppClass;
  const { ApplicationV2 } = foundry.applications.api;
  AppClass = class TableRulesApp extends ApplicationV2 {
    static DEFAULT_OPTIONS = {
      id: WINDOW_ID,
      tag: "form",
      classes: ["table-rules"],
      window: { title: "TABLERULES.title", icon: "fa-solid fa-scale-balanced", resizable: true },
      position: { width: 540, height: "auto" },
      form: {
        closeOnSubmit: true,
        handler: function (event, form) {
          return log().guard("save", async () => {
            const { rejected } = await applyChanges(readForm(form));
            if (rejected.length) ui.notifications.warn(loc("rejected"));
          });
        }
      },
      actions: {
        cancel: function () { return log().guard("cancel", () => this.close()); },
        preset: function (event, target) { return presetAction.call(this, target?.dataset?.preset); },
        report: function () { return log().guard("report", () => log().openReport("error", { rules: rules() })); }
      }
    };

    async _renderHTML() {
      return (await log().guard("window", () => windowHTML(viewModel()))) ?? "";
    }

    _replaceHTML(result, content) {
      content.innerHTML = result;
    }

    _onRender() {
      const master = this.element.querySelector('input[name="master"]');
      master?.addEventListener("change", () => log().guard("master toggle", () => {
        for (const el of this.element.querySelectorAll('[name^="rule:"]')) el.disabled = !master.checked;
      }));
    }
  };
  return AppClass;
}

export function open() {
  const app = foundry.applications.instances?.get(WINDOW_ID) ?? new (appClass())();
  app.render({ force: true });
  return app;
}
