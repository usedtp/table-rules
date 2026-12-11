import { log } from "./diag.mjs";
import { MODULE_ID } from "./settings.mjs";

export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]));
const loc = key => game.i18n.localize(`TABLERULES.${key}`);

export function noticeHTML(changes) {
  const items = changes.map(c => `<li>${esc(c.label)}: ${esc(c.text)}</li>`).join("");
  const button = (category, key) => `<button type="button" data-table-rules-report="${category}">${esc(loc(key))}</button>`;
  return `<div class="table-rules-notice"><h4>${esc(loc("notice.title"))}</h4><ul>${items}</ul>`
    + `<div class="table-rules-buttons">${button("error", "notice.error")}${button("unclear", "notice.unclear")}</div></div>`;
}

/** Public card listing what changed, one per Save. */
export function postNotice(changes, { whisper } = {}) {
  return ChatMessage.implementation.create({
    content: noticeHTML(changes),
    speaker: { alias: loc("title") },
    flags: { [MODULE_ID]: { changes } },
    ...(whisper ? { whisper } : {})
  });
}

/** A notice's changes, only when a GM wrote the card. Any user can post a card that looks the same (TR-5). */
export function trustedChanges(message) {
  const changes = message?.flags?.[MODULE_ID]?.changes;
  return Array.isArray(changes) && message.author?.isGM ? changes : null;
}

const CATEGORIES = ["error", "unclear"];

/** Wire the Error / Unclear buttons on a notice card written by a GM. Cards from anyone else get no buttons. */
export function bindNotice(message, html) {
  if (!message?.flags?.[MODULE_ID]?.changes) return;
  const buttons = [...html.querySelectorAll("[data-table-rules-report]")];
  if (!trustedChanges(message)) {
    for (const button of buttons) button.remove();
    return;
  }
  for (const button of buttons) {
    button.addEventListener("click", () => log().guard("notice report", () => {
      // Read the card again at click time: it may have been edited or deleted since it was drawn.
      const changes = trustedChanges(game.messages.get(message.id));
      const category = button.dataset.tableRulesReport;
      if (!changes || !CATEGORIES.includes(category)) return;
      return log().openReport(category, { messageId: message.id, changes });
    }));
  }
}
