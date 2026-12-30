// What floats over the panel: the ⋯ menu, the Start over sheet, the keyboard shortcut sheet, and the not-a-website
// empty state with its recent sites.
import { state, m, render, actions } from "../state.js";
import { el, icon, button, favicon, day } from "../ui.js";
import { previewUrl } from "../../lib/sgtm.js";
import { AI_SERVICES } from "../../lib/ai.js";

function trap(node) {
  // Focus stays inside a modal sheet: Tab from the last control goes to the first and back.
  node.addEventListener("keydown", (e) => {
    if (e.key !== "Tab") return;
    const f = [...node.querySelectorAll("button, input, select, a[href], [tabindex='0']")].filter((x) => !x.disabled);
    if (!f.length) return;
    if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
    else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
  });
  return node;
}

export function menu() {
  const t = m().menu;
  const ob = m().onboarding;
  const item = (ico, label, run, right = null, kbd = null) => el("button", { class: "mi", type: "button", role: "menuitem", onclick: () => { state.layer = null; run(); } },
    icon(ico), label, right ? el("span", { class: "r", text: right }) : null, kbd ? el("span", { class: "kbd", text: kbd }) : null);
  const langs = Object.keys(m().languages);
  const themes = ["system", "light", "dark"];
  return [el("div", { class: "scrim", style: { background: "transparent" }, onclick: () => { state.layer = null; render(); } }),
    el("div", { class: "menu", role: "menu", "aria-label": t.label, style: { position: "fixed" } },
      item("restart", m().startOver, () => actions.askStartOver(), null, "Alt N"),
      item("filter", t.platforms, () => actions.toSetup()),
      item("list", t.history, () => actions.showTab("history")),
      el("div", { class: "sep" }),
      item("globe", ob.language, () => actions.setLang(langs[(langs.indexOf(state.lang) + 1) % langs.length]), m().languages[state.lang]),
      item("moon", ob.theme, () => actions.setTheme(themes[(themes.indexOf(state.theme) + 1) % themes.length]), m().theme[state.theme]),
      item("eye-off", t.mask, () => actions.setMask(!state.mask), state.mask ? t.on : t.off),
      state.setup.host ? item("route", m().server.menu, () => { state.layer = { kind: "server" }; render(); }, state.serverUrl ? t.on : t.off) : null,
      item("ai", m().ai.menu, () => { state.layer = { kind: "ai" }; render(); }, state.ai ? AI_SERVICES[state.ai.service].label : t.off),
      el("div", { class: "sep" }),
      item("keyboard", t.shortcuts, () => { state.layer = { kind: "shortcuts" }; render(); }, null, "?"),
      item("help", t.tour, () => actions.tourTo(0)),
      item("ext", t.window, () => actions.openWindow()))];
}

export function resetSheet() {
  const r = m().reset;
  const live = Boolean(state.live);
  const model = actions.model();
  const hits = model.rows.filter((x) => x.kind === "hit").length;
  const opt = (id, label, help, checked) => el("label", { class: "opt", for: id }, el("input", { id, type: "checkbox", checked }), el("span", { class: "cb" }, icon("check")),
    el("span", {}, el("b", { text: label }), el("span", { class: "small", text: help })));
  const sheet = trap(el("div", { class: "sheet", role: "dialog", "aria-modal": "true", "aria-labelledby": "resetTitle" },
    el("h2", { class: "h2", id: "resetTitle", text: live ? r.titleLive : r.title }),
    el("p", { class: "p", style: { fontSize: "var(--fs-s)" }, text: r.body }),
    el("div", { style: { marginTop: "12px" } }, opt("resetKeep", r.keep, r.keepHelp(hits, model.steps.length), true), opt("resetCookies", r.cookies, r.cookiesHelp, state.setup.clear)),
    el("div", { class: "acts" }, button(r.cancel, () => { state.layer = null; render(); }, { cls: "btn", id: "resetCancel" }),
      button(m().startOver, () => actions.startOver({ keep: document.getElementById("resetKeep").checked, clearCookies: document.getElementById("resetCookies").checked }), { cls: "btn primary", ico: "restart", id: "resetGo" }))));
  return [el("div", { class: "scrim", onclick: () => { state.layer = null; render(); } }), sheet];
}

export function shortcutsSheet() {
  const sheet = trap(el("div", { class: "sheet", role: "dialog", "aria-modal": "true", "aria-labelledby": "keysTitle" },
    el("h2", { class: "h2", id: "keysTitle", text: m().menu.shortcuts }),
    el("table", { class: "keys" }, m().shortcuts.map(([k, v]) => el("tr", {}, el("td", {}, el("span", { class: "kbd", text: k })), el("td", { text: v })))),
    el("div", { class: "acts" }, button(m().close, () => { state.layer = null; render(); }, { cls: "btn primary" }))));
  return [el("div", { class: "scrim", onclick: () => { state.layer = null; render(); } }), sheet];
}

export function notWebView() {
  const e = m().errors;
  const sites = [];
  const seen = new Set();
  for (const r of state.history.list) {
    if (!r.stoppedAt || seen.has(r.host)) continue;
    seen.add(r.host);
    sites.push(r);
    if (sites.length === 5) break;
  }
  const tone = (r) => (r.summary?.status === "pass" ? "ok" : r.summary?.status === "fail" ? "broken" : "warning");
  return el("div", { class: "empty" },
    el("div", { class: "ill" }, icon("globe")),
    el("h2", { class: "h2", text: e.notWebTitle }),
    el("p", { class: "p", style: { marginTop: "6px", fontSize: "var(--fs-s)" }, text: e.notWebBody(m().name) }),
    sites.length ? el("div", { class: "recent" }, el("h3", { class: "h3", text: e.recent }),
      sites.map((r) => el("button", { class: "rr", type: "button", style: { width: "100%", border: 0, borderBottom: "1px solid var(--line)", background: "none", cursor: "pointer", textAlign: "left" }, onclick: () => actions.openSite(r) },
        favicon(r.site, 18), el("span", { class: "g", text: r.host }),
        r.summary?.score != null ? el("span", { class: `score-chip ${tone(r)}`, text: String(r.summary.score) }) : null,
        el("span", { class: "small", text: day(r.startedAt) })))) : null);
}

/**
 * Connect the site's server container: a Tag Manager preview found in an open tab with one click, a pasted preview
 * link, or an ai tagging server's address and admin token, each tested before it is kept; and how to get there.
 */
export function serverSheet() {
  const t = m().server;
  const host = state.setup.host;
  const status = el("p", { class: "small", role: "status", style: { minHeight: "16px", marginTop: "8px" }, text: state.serverUrl ? t.connected(state.serverUrl) : "" });
  const field = (id, label, attrs) => el("label", { for: id, style: { display: "block", marginTop: "10px" } }, el("span", { class: "small", text: label }),
    el("div", { class: "input", style: { marginTop: "4px" } }, el("input", { id, autocomplete: "off", spellcheck: "false", style: { flex: "1", minWidth: "0", border: "0", outline: "0", background: "transparent", color: "var(--fg)", fontSize: "var(--fs-s)" }, ...attrs })));
  const connect = async (url, token) => {
    status.textContent = t.testing;
    const r = await actions.serverSave(url, token);
    status.textContent = r.ok ? t.connected(r.url) : t.error(r.error);
    if (r.ok) document.getElementById("srvToken").value = "";
  };
  const found = (state.previews ?? []).slice(0, 3);
  const foundList = found.length ? el("div", { class: "found", style: { marginTop: "10px" } }, el("div", { class: "small", text: t.foundInTabs }),
    found.map((p) => el("div", { class: "file", style: { marginTop: "6px" } }, el("span", { class: "ficon" }, icon("route")),
      el("div", { class: "fn" }, el("b", { text: p.id }), el("span", { class: "small", text: `${new URL(p.url).host} · ${p.env}` })),
      button(t.use, () => { document.getElementById("srvUrl").value = previewUrl(p); connect(previewUrl(p), ""); }, { cls: "btn" })))) : null;
  const steps = (title, list) => el("div", { style: { marginTop: "8px" } }, el("b", { class: "small", style: { color: "var(--fg)" }, text: title }),
    el("ol", { class: "small", style: { margin: "4px 0 0", paddingLeft: "18px" } }, list.map((x) => el("li", { style: { marginTop: "3px" }, text: x }))));
  const guide = el("details", { class: "guide", style: { marginTop: "12px" } }, el("summary", { class: "small", style: { cursor: "pointer", color: "var(--accent)" }, text: t.howTitle }),
    steps(t.sgtmTitle, t.howSgtm), steps(t.title, t.howAits), el("p", { class: "small", style: { marginTop: "8px" }, text: t.howNote }));
  if (!state.serverUrl && !found.length) guide.open = true;
  const sheet = trap(el("div", { class: "sheet", role: "dialog", "aria-modal": "true", "aria-labelledby": "srvTitle", style: { maxHeight: "90vh", overflowY: "auto" } },
    el("h2", { class: "h2", id: "srvTitle", text: t.sheetTitle }),
    el("p", { class: "p", style: { fontSize: "var(--fs-s)" }, text: t.sheetBody(host) }),
    foundList,
    field("srvUrl", t.url, { type: "url", placeholder: t.urlPlaceholder, value: state.serverUrl && state.serverKind !== "sgtm" ? state.serverUrl : "" }),
    field("srvToken", t.token, { type: "password" }),
    status,
    guide,
    el("div", { class: "acts" },
      state.serverUrl ? button(t.remove, async () => { await actions.serverRemove(); status.textContent = ""; document.getElementById("srvUrl").value = ""; }, { cls: "btn", id: "srvRemove" }) : null,
      button(m().close, () => { state.layer = null; render(); }, { cls: "btn", id: "srvClose" }),
      button(t.save, () => connect(document.getElementById("srvUrl").value, document.getElementById("srvToken").value), { cls: "btn primary", id: "srvSave" }))));
  return [el("div", { class: "scrim", onclick: () => { state.layer = null; render(); } }), sheet];
}

/** Connect an AI service with the person's own key: what it is for, what would be sent, and where the key is kept. */
const OTHER = "other…"; // no model has this ID

export function aiSheet() {
  const t = m().ai;
  const close = () => { state.layer = null; render(); };
  let service = state.ai?.service ?? "anthropic";
  const saved = () => state.ai?.service === service;
  const status = el("p", { class: "small", role: "alert", style: { minHeight: "16px", marginTop: "8px" } });
  const field = (id, label, control) => el("label", { for: id, style: { display: "block", marginTop: "10px" } }, el("span", { class: "small", text: label }), el("div", { class: "input", style: { marginTop: "4px" } }, control));
  const key = el("input", { id: "aiKey", class: "bare", type: "password", autocomplete: "off", spellcheck: "false" });
  const model = el("select", { id: "aiModel", class: "bare", onchange: () => { other.hidden = model.value !== OTHER; if (!other.hidden) otherId.focus(); } });
  const otherId = el("input", { id: "aiModelId", class: "bare", autocomplete: "off", spellcheck: "false" });
  const other = field("aiModelId", t.otherId, otherId);
  other.hidden = true;
  const reload = button(t.load, () => loadModels(), { cls: "linkbtn", id: "aiLoad" });
  const listed = el("span", { class: "small", role: "status", id: "aiListed" });
  /** Default, the service's list, and Other for an ID it does not show. The chosen one stays, listed or not. */
  const options = (models, chosen) => {
    const known = !chosen || chosen === OTHER || models.some((x) => x.id === chosen);
    model.replaceChildren(...[{ id: "", label: t.usual(AI_SERVICES[service].model) }, ...(known ? [] : [{ id: chosen, label: chosen }]), ...models, { id: OTHER, label: t.other }]
      .map((x) => el("option", { value: x.id, selected: x.id === chosen }, x.label === x.id || !x.id || x.id === OTHER ? x.label : `${x.label} (${x.id})`)));
    model.value = chosen;
    other.hidden = chosen !== OTHER;
  };
  let asked = 0;
  const loadModels = async () => {
    const mine = ++asked;
    const name = AI_SERVICES[service].label;
    status.textContent = "";
    listed.textContent = t.loading;
    try {
      const models = await actions.aiModels({ service, key: key.value });
      if (mine !== asked) return; // another service was picked meanwhile
      listed.textContent = models ? t.listed(models.length, name) : "";
      if (models) { options(models, model.value); reload.textContent = t.reload; } else { status.textContent = t.keyMissing; key.focus(); }
    } catch (err) {
      if (mine !== asked) return;
      listed.textContent = "";
      status.textContent = t.errors[err.kind ?? "other"](name, err.detail);
    }
  };
  const link = el("a", { target: "_blank", rel: "noreferrer", class: "small", style: { color: "var(--accent)" } });
  const sent = el("p", { class: "small", id: "aiSent", style: { marginTop: "10px" } });
  const fill = () => {
    const s = AI_SERVICES[service];
    key.placeholder = saved() ? t.keySaved : "";
    asked++;
    options([], saved() ? state.ai.model : "");
    otherId.value = "";
    reload.textContent = t.load;
    listed.textContent = t.loadHint(s.label);
    link.href = s.keys;
    link.textContent = t.getKey(s.label);
    sent.textContent = t.sends(s.label, s.host);
  };
  const pick = el("select", { id: "aiService", class: "bare", onchange: () => { service = pick.value; key.value = ""; status.textContent = ""; fill(); } },
    Object.entries(AI_SERVICES).map(([id, s]) => el("option", { value: id, selected: id === service }, s.label === s.maker ? s.label : `${s.label} (${s.maker})`)));
  fill();
  // A saved key is this service's own, so the list is fetched at once; a key being typed waits for the button.
  if (state.ai) loadModels();
  const sheet = trap(el("form", { class: "sheet", role: "dialog", "aria-modal": "true", "aria-labelledby": "aiTitle", onsubmit: async (e) => {
    e.preventDefault();
    if (await actions.aiSave({ service, key: key.value, model: model.value === OTHER ? otherId.value : model.value })) close(); else { status.textContent = t.keyMissing; key.focus(); }
  } },
    el("h2", { class: "h2", id: "aiTitle", text: t.title }),
    el("p", { class: "p", style: { fontSize: "var(--fs-s)" }, text: t.body }),
    field("aiService", t.service, pick), field("aiKey", t.key, key), link, field("aiModel", t.model, model), el("p", { class: "small", style: { marginTop: "4px" } }, reload, " ", listed), other,
    sent, el("p", { class: "small", style: { marginTop: "6px" }, text: t.kept }), status,
    el("div", { class: "acts" },
      state.ai ? button(t.remove, async () => { await actions.aiRemove(); close(); }, { cls: "btn", id: "aiRemove" }) : null,
      button(m().close, close, { cls: "btn", id: "aiClose" }),
      button(t.save, null, { cls: "btn primary", id: "aiSave", type: "submit" }))));
  return [el("div", { class: "scrim", onclick: close }), sheet];
}
