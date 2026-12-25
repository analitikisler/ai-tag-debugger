// Setup (state "ready"): which platforms are being tested, the measurement plan, the start options and Start
// recording. The selection and the plan are remembered per site; Start asks for site access from the click.
import { state, m, actions, render } from "../state.js";
import { el, icon, button } from "../ui.js";
import { siteOf } from "../../core/redact.js";
import { previewForSite, previewUrl } from "../../lib/sgtm.js";
import { PLATFORM_GROUPS } from "../model.js";
import { PROVIDERS } from "../../core/parsers.js";

// Clarity is called by its short name in the picker, as the people who use it do.
export const platformName = (key) => (key === "clarity" ? "Clarity" : PROVIDERS[key] ?? key);

function pick(key) {
  const on = state.setup.platforms.includes(key);
  const detected = state.setup.detected.includes(key);
  return el("button", {
    class: `pick${on ? " on" : ""}`, type: "button", "aria-pressed": String(on), "data-platform": key,
    onclick: () => actions.togglePlatform(key),
  }, el("span", { class: "bx" }, on ? icon("check") : null), platformName(key), detected ? el("span", { class: "det", text: m().setup.onPage }) : null);
}

/** A section that takes one optional file: what it holds once loaded, or a place to drop or choose it. */
function fileSection({ n, title, id, loaded, card, drop, help, error, onFile, onRemove, more = null }) {
  const t = m().setup;
  const input = el("input", { id, type: "file", accept: ".json,application/json", hidden: true, onchange: async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) await onFile(file);
  } });
  const choose = (cls, text) => el("label", { class: cls, for: id, tabindex: "0", text, onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); input.click(); } } });
  let body;
  if (loaded) {
    body = el("div", { class: "file" },
      el("span", { class: "ficon" }, icon("file")),
      el("div", { class: "fn" }, el("b", { text: loaded.name }), el("span", { class: "small", text: card })),
      choose("btn ghost", t.change),
      button("", onRemove, { cls: "btn ghost icon", ico: "x", title: t.remove }));
    body.lastChild.setAttribute("aria-label", t.remove);
  } else {
    body = el("div", { class: "drop" },
      el("span", { class: "ficon", style: { color: "var(--fg-3)" } }, icon("file", "l")),
      el("span", { class: "small", style: { flex: 1 }, text: drop }),
      choose("btn", t.chooseFile));
    body.addEventListener("dragover", (e) => { e.preventDefault(); body.classList.add("over"); });
    body.addEventListener("dragleave", () => body.classList.remove("over"));
    body.addEventListener("drop", async (e) => {
      e.preventDefault();
      body.classList.remove("over");
      const file = e.dataTransfer?.files?.[0];
      if (file) await onFile(file);
    });
  }
  return el("section", { class: "setup-sec" },
    el("h2", { class: "h3" }, `${n} · ${title} `, el("span", { style: { textTransform: "none", letterSpacing: 0, fontWeight: 400, color: "var(--fg-3)" }, text: t.optional })),
    input, body,
    error ? el("div", { class: "note danger", role: "alert" }, icon("warn"), el("span", { text: m()[error] ?? t[error] ?? error })) : null,
    el("p", { class: "small", style: { marginTop: "8px" }, text: help }), more);
}

function planSection() {
  const t = m().setup;
  const { plan, planError } = state.setup;
  return fileSection({ n: 2, title: t.q2, id: "planFile", loaded: plan, card: plan && t.planCard(plan.plan.events.length), drop: t.drop, help: t.planHelp, error: planError,
    onFile: (f) => actions.loadPlanFile(f), onRemove: () => actions.removePlan() });
}

function containerSection() {
  const t = m().setup;
  const { gtm, gtmError, gtmFound } = state.setup;
  const read = !gtm && gtmFound.length ? [el("div", { class: "acts", style: { marginTop: "8px" } }, gtmFound.map((c) => button(t.gtmRead(c.id), () => actions.readLive(c), { cls: "btn", ico: "download" }))),
    el("p", { class: "small", style: { marginTop: "6px" }, text: t.gtmReadHelp })] : null;
  return fileSection({ n: 3, title: t.gtmTitle, id: "gtmFile", loaded: gtm && { name: gtm.name ?? t.gtmLiveName }, card: gtm && (gtm.url ? t.gtmLiveCard(gtm.id, gtm.version, gtm.tags) : t.gtmCard(gtm.id, gtm.tags)), drop: t.gtmDrop, help: t.gtmHelp, error: gtmError,
    onFile: (f) => actions.loadContainerFile(f), onRemove: () => actions.removeContainer(), more: read });
}

/**
 * The site's server container (optional): connected, a Tag Manager preview found in an open tab and offered with one
 * click, or a short word on what connecting gives and how.
 */
function serverSection() {
  const t = m().server;
  const s = state.setup;
  const open = () => { state.layer = { kind: "server" }; render(); };
  const head = el("h2", { class: "h3" }, `4 · ${t.setupTitle} `, el("span", { style: { textTransform: "none", letterSpacing: 0, fontWeight: 400, color: "var(--fg-3)" }, text: m().setup.optional }));
  let body;
  const found = previewForSite(state.previews ?? [], s.host, siteOf);
  if (state.serverUrl) {
    const kind = state.serverKind === "sgtm" ? t.sgtmTitle : t.title;
    body = [el("div", { class: "file" }, el("span", { class: "ficon" }, icon("route")),
      el("div", { class: "fn" }, el("b", { text: kind }), el("span", { class: "small", text: state.serverUrl })),
      button(m().setup.change, open, { cls: "btn ghost" })),
    el("p", { class: "small", style: { marginTop: "8px" }, text: state.serverKind === "sgtm" ? t.setupSgtmConnected : t.setupAitsConnected })];
  } else if (found) {
    body = el("div", { class: "note", role: "status" }, icon("route"), el("div", {},
      el("b", { style: { display: "block", color: "var(--fg)" }, text: t.foundTitle(found.id, new URL(found.url).host) }),
      el("span", { text: t.foundBody }),
      el("div", { class: "acts" }, button(t.foundConnect, async () => {
        const r = await actions.serverSave(previewUrl(found), "");
        if (!r.ok) open();
      }, { cls: "btn primary", id: "srvFoundConnect" }), button(t.how, open, { cls: "linkbtn muted" }))));
  } else {
    body = [el("p", { class: "small", text: t.setupIntro }),
      el("div", { class: "acts", style: { marginTop: "8px" } }, button(t.connect, open, { cls: "btn", id: "srvOpen" }))];
  }
  return el("section", { class: "setup-sec" }, head, body);
}

function option(id, label, help, checked, onchange) {
  return el("label", { class: "opt", for: id },
    el("input", { id, type: "checkbox", checked, onchange: (e) => onchange(e.target.checked) }),
    el("span", { class: "cb" }, icon("check")),
    el("span", {}, el("b", { text: label }), el("span", { class: "small", text: help })));
}

export function setupView() {
  const t = m().setup;
  const s = state.setup;
  const e = m().errors;
  const denied = s.denied ? el("div", { class: "setup-sec", style: { borderBottom: 0, paddingBottom: 0 } },
    el("div", { class: "note danger", role: "alert", style: { marginTop: 0 } }, icon("lock"),
      el("div", {}, el("b", { style: { display: "block", color: "var(--fg)" }, text: e.deniedTitle }), el("span", { text: e.deniedBody(m().name) }),
        el("div", { class: "acts" }, button(m().onboarding.allow, () => actions.askAccess(), { cls: "btn primary" }), button(e.why, () => actions.tourTo(2), { cls: "linkbtn muted" }))))) : null;
  const platforms = el("section", { class: "setup-sec" },
    el("div", { class: "row" }, el("h2", { class: "h3", text: `1 · ${t.q1}` }),
      s.detected.length ? button(t.selectDetected, () => actions.selectDetected(), { cls: "linkbtn" }) : null),
    PLATFORM_GROUPS.map(([group, keys]) => el("div", { class: "grp", role: "group", "aria-label": t.groups[group] }, el("div", { class: "gl", text: t.groups[group] }), el("div", { class: "picks" }, keys.map(pick)))),
    s.platforms.length ? null : el("p", { class: "hintline", role: "status", text: t.pickOne }),
    el("div", { class: "note" }, icon("info"), el("span", { text: t.note })));
  const options = el("section", { class: "setup-sec" },
    option("optReload", t.reload, t.reloadHelp, s.reload, (v) => actions.setOption("reload", v)),
    option("optClear", t.clear, t.clearHelp, s.clear, (v) => actions.setOption("clear", v)),
    option("optTest", t.test, t.testHelp, s.test, (v) => actions.setOption("test", v)),
    s.test ? el("div", { class: "subopt" }, option("optTestGa4", t.testGa4, t.testGa4Help, s.testGa4, (v) => actions.setOption("testGa4", v))) : null,
    option("optDebug", t.debug, t.debugHelp, s.debug, (v) => actions.setOption("debug", v)),
    option("optBlock", t.block, t.blockHelp, s.block, (v) => actions.setOption("block", v)),
    option("optGpc", t.gpc, t.gpcHelp, s.gpc, (v) => actions.setOption("gpc", v)),
    s.startFailed ? el("div", { class: "note danger", role: "alert" }, icon("warn"), el("span", { text: t.testFailed })) : null);
  const start = el("button", { id: "record", class: "btn rec lg block", type: "button", disabled: !s.platforms.length, onclick: () => actions.start() },
    el("span", { class: "dotw" }), t.start, el("span", { class: "kbd", text: "Alt R" }));
  return el("div", { class: "setup" }, denied, platforms, planSection(), containerSection(), serverSection(), options,
    el("div", { class: "cta" }, start, el("p", { class: "small summary-line", text: t.summary(s.platforms.length, s.plan ? s.plan.plan.events.length : null) })));
}
