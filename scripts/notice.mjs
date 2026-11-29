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

/** Wire the Error / Unclear buttons on a notice card. */
export function bindNotice(message, html) {
  const changes = message?.flags?.[MODULE_ID]?.changes;
  if (!changes) return;
  for (const button of html.querySelectorAll("[data-table-rules-report]")) {
    button.addEventListener("click", () => log().guard("notice report",
      () => log().openReport(button.dataset.tableRulesReport, { messageId: message.id, changes })));
  }
}
