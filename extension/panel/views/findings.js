// The Findings tab (§8): the verdict with its score, the finding cards worst first, the checks that passed, plan
// coverage, the platforms recorded but not checked, and the report and exports. Before Stop: the live warnings.
import { state, m, all, render, actions } from "../state.js";
import { el, icon, button, copy, upper, when } from "../ui.js";
import { PROVIDERS } from "../../core/parsers.js";
import { stepNo, stepInfo } from "./common.js";
import { ticketText } from "../../lib/ticket.js";
import { AI_SERVICES, explanationFor } from "../../lib/ai.js";

const SEVERITIES = ["broken", "risk", "warning", "info"];
const firstSentence = (s) => String(s ?? "").match(/^.*?[.!?](?=\s|$)/s)?.[0] ?? String(s ?? "");
/** "meta:PageView" → "Meta PageView": the checks key events by platform, readers name them. */
const readable = (s) => String(s ?? "").replace(/\b([a-z_]+):([\w.-]+)/g, (all, p, name) => (PROVIDERS[p] ? `${PROVIDERS[p]} ${name}` : all));

/**
 * The cards the tab shows, one per distinct finding, worst first; the tab's count and the severity pills are
 * counted from this same list, so the numbers always agree with what is on screen.
 */
export function findingCards(a, model) {
  const seen = new Set();
  const uniq = (f) => {
    const k = [f.severity, f.check, f.platform, f.event, f.step, f.detail].join("|");
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  };
  const stepAt = (f) => model.steps.findIndex((s) => s.label === f.step);
  const problems = a.findings.filter((f) => SEVERITIES.includes(f.severity)).filter(uniq)
    .sort((x, y) => SEVERITIES.indexOf(x.severity) - SEVERITIES.indexOf(y.severity) || stepAt(x) - stepAt(y));
  const passed = a.findings.filter((f) => f.severity === "ok").filter(uniq);
  const unselected = model.chosen ? Object.keys(model.counts).filter((k) => !model.chosen.includes(k)) : [];
  const counts = Object.fromEntries([...SEVERITIES, "ok"].map((sv) => [sv, sv === "ok" ? passed.length : problems.filter((f) => f.severity === sv).length]));
  if (unselected.length) counts.info += 1;
  return { problems, passed, unselected, counts };
}

/** Plan coverage over the plan's own events: how many of them were seen, out of all of them. */
export function coverageOf(cov) {
  const c = cov.counts ?? {};
  return { seen: (c.implemented ?? 0) + (c.missing_params ?? 0) + (c.wrong_values ?? 0), total: cov.planned };
}

function beforeStop(model) {
  const t = m().findings;
  const d = m().detail;
  const warnings = model.rows.filter((r) => r.check && r.check.state !== "ok");
  return el("div", { class: "before" }, el("p", { class: "p", text: t.before }), el("p", { class: "small", style: { marginTop: "10px" }, text: t.liveWarnings }),
    warnings.length ? el("ul", {}, warnings.map((r) => el("li", {}, button(`${r.name}: ${r.check.problems.map((p) => (p.kind === "missing" ? d.problems.missing(p.param) : p.kind === "valueTotal" ? d.problems.valueTotal(p.value, p.total) : d.problems.noCurrency)).join("; ")}`, () => actions.showRow(r.key), { cls: "linkbtn", title: null }))))
      : el("p", { class: "small", text: t.noLive }));
}

function verdictBlock(a, counts) {
  const t = m().findings;
  const sev = all().severity;
  const v = a.verdict;
  const tone = v.status === "pass" ? "ok" : v.status === "fail" ? "broken" : "warning";
  const pills = [...SEVERITIES, "ok"].map((s) => {
    const n = counts[s] ?? 0;
    const label = s === "ok" ? t.passedPill(n) : `${n} ${sev[s]}`;
    return el("button", { type: "button", class: `sv ${n ? s : "zero"}`, "aria-pressed": String(state.findingsFilter === s), disabled: !n,
      onclick: () => { state.findingsFilter = state.findingsFilter === s ? null : s; if (s === "ok") state.passedOpen = true; render(); } }, label);
  });
  return el("div", { class: "verdict", id: "verdict" },
    el("div", { class: "ring", style: { background: `conic-gradient(var(--${tone}) ${v.score ?? 0}%, var(--line) 0)` }, role: "img", "aria-label": `${v.score ?? "–"} ${t.of100}` },
      el("div", {}, el("div", {}, el("b", { text: String(v.score ?? "–") }), el("small", { text: t.of100 })))),
    el("div", {}, el("div", { class: "vstat", style: { color: `var(--${tone})` } }, icon(v.status === "pass" ? "check" : "warn", "l"), t.status[v.status] ?? v.statusText),
      el("div", { class: "vhead", text: v.headline }), el("div", { class: "sevs" }, pills)));
}

/** The container's tags that send the finding's event, with why each did or did not fire. */
function gtmLines(f) {
  const t = m().findings;
  if (!f.gtm) return null;
  if (!f.gtm.length) return el("div", { class: "fix gtmline", text: t.gtmNoTag });
  return el("div", { class: "fix gtmline" }, el("b", { text: t.gtm }), el("ul", { class: "gtmtags" }, f.gtm.map((tag) => el("li", {}, el("b", { text: tag.name }), tag.evaluation ? `: ${tag.evaluation.why}` : ""))));
}

/** The open recording against an earlier one: events and parameters that stopped, problems that came and went. */
function diffCard() {
  const t = m().findings.diff;
  const d = state.diff;
  if (!d || d.rec !== state.rec) {
    const earlier = state.history.list.some((r) => r.stoppedAt && r.id !== state.history.undo && r.host === state.recording.host && r.startedAt < state.recording.startedAt);
    return earlier ? el("div", { class: "diff" }, button(t.start, () => actions.compareWith(), { cls: "linkbtn", id: "diffStart" })) : null;
  }
  const name = (e) => `${PROVIDERS[e.platform] ?? e.platform} ${e.event}${e.id ? ` (${e.id})` : ""}`;
  const problem = (f) => firstSentence(readable(f.detail));
  const block = (title, items) => (items.length ? [el("h4", { text: title }), el("ul", {}, items.map((text) => el("li", { text })))] : []);
  const r = d.result;
  const blocks = r ? [
    ...block(t.gone, r.gone.filter((e) => e.visited).map(name)),
    ...block(t.params, r.params.map((e) => t.lost(name(e), e.lost.join(", ")))),
    ...block(t.new, r.new.map(problem)),
    ...block(t.fixed, r.fixed.map(problem)),
    ...block(t.added, r.added.map(name)),
    ...block(t.goneUnvisited, r.gone.filter((e) => !e.visited).map(name)),
  ] : [];
  return el("section", { class: "diff", id: "diff" },
    el("div", { class: "row" }, el("b", { text: t.title(when(d.when)) }), button(t.close, () => { state.diff = null; render(); }, { cls: "linkbtn" })),
    r ? (blocks.length ? blocks : el("p", { class: "small", text: t.same })) : el("p", { class: "small", role: "alert", text: t.failed }),
    r ? el("p", { class: "small", text: t.note }) : null);
}

/** A model's text: **bold** and `code` as the report shows them, everything else as plain text. */
const rich = (text) => String(text).split(/(\*\*[^*]+\*\*|`[^`]+`)/).map((part) => (part.startsWith("**") && part.length > 4 ? el("b", { text: part.slice(2, -2) }) : part.startsWith("`") && part.length > 2 ? el("code", { text: part.slice(1, -1) }) : part));

/** Explain with AI: the offer and what it would send, the wait, what went wrong, or the summary the model wrote. */
function aiCard(a) {
  const t = m().ai;
  const x = state.recording.explained;
  const asking = state.explain?.rec === state.rec ? state.explain : null;
  const settings = () => { state.layer = { kind: "ai" }; render(); };
  if (!x && !a.findings.some((f) => ["broken", "risk", "warning"].includes(f.severity))) return null;
  if (asking?.stop) return el("section", { class: "ai", id: "ai", role: "status" }, el("div", { class: "row" }, el("span", { class: "wait" }, el("span", { class: "spinner" }), t.asking(AI_SERVICES[state.ai?.service]?.label ?? "")), button(t.stop, asking.stop, { cls: "linkbtn", id: "aiStop" })), el("p", { class: "small", text: t.wait }));
  const service = state.ai ? AI_SERVICES[state.ai.service] : null;
  const error = asking?.error ? el("div", { class: "note danger", role: "alert" }, icon("warn"), el("span", { text: t.errors[asking.error.kind](AI_SERVICES[asking.error.service].label, asking.error.detail) })) : null;
  const elsewhere = Boolean(state.explain?.stop); // one question at a time: another recording's is still open
  const ask = (label) => button(label, () => actions.explain(), { cls: "btn", ico: "ai", id: "aiExplain", disabled: elsewhere });
  const notice = service ? el("p", { class: "small" }, t.sends(service.label, service.host), " ", button(`${t.settings} (${state.ai.model || service.model})`, settings, { cls: "linkbtn", id: "aiSettings" })) : el("p", { class: "small", text: t.offer });
  if (!x) return el("section", { class: "ai", id: "ai" }, ask(t.explain), error, notice);
  const also = x.summary.also_check;
  return el("section", { class: "ai", id: "ai" },
    el("div", { class: "row" }, el("b", { class: "wait" }, icon("ai"), t.summary), button(t.removeText, () => actions.removeExplanations(), { cls: "linkbtn", id: "aiForget" })),
    x.summary.headline ? el("p", { class: "lead" }, rich(x.summary.headline)) : null,
    x.summary.points.length ? el("ul", {}, x.summary.points.map((p) => el("li", {}, el("span", { class: `sevlab ${p.severity}`, text: upper(all().severity[p.severity]) }), " ", rich(p.text)))) : null,
    also.length ? [el("h4", { text: t.also }), el("ul", {}, also.map((text) => el("li", {}, rich(text))))] : null,
    el("p", { class: "small", text: t.by(x.name, x.model, when(x.at)) }),
    ask(t.again), error, notice);
}

/** What the model said about one finding, marked as its words. */
function aiLines(f) {
  const t = m().ai;
  const x = explanationFor(f, state.recording.explained);
  if (!x) return null;
  return el("div", { class: "ailines" }, el("div", { class: "aihead" }, icon("ai", "s"), t.short),
    x.impact ? el("p", {}, rich(x.impact)) : null,
    x.likely_cause ? el("p", {}, el("b", { text: `${t.cause} ` }), rich(x.likely_cause)) : null,
    x.fix_steps.length ? el("ol", {}, x.fix_steps.map((s) => el("li", {}, rich(s)))) : null);
}

function findingCard(f, model, showFix) {
  const t = m().findings;
  const sev = all().severity;
  const step = model.steps.find((s) => s.label === f.step) ?? null;
  const where = el("span", { class: "where" }, step ? stepNo(step) : null, [step ? stepInfo(step).title : f.step ?? t.whole, f.platform ? PROVIDERS[f.platform] ?? f.platform : null].filter(Boolean).join(" · "));
  const row = actions.rowForFinding(f);
  const detail = readable(f.detail);
  const title = firstSentence(detail);
  const rest = detail.slice(title.length).trim() || all().consequence[f.check] || "";
  const fix = showFix ? all().fix[f.check] : null;
  const ticket = () => copy(ticketText({
    title, text: rest, severity: sev[f.severity], fix: all().fix[f.check],
    platform: f.platform ? PROVIDERS[f.platform] ?? f.platform : null, event: f.event, step: step ? stepInfo(step).title : f.step,
    page: step?.url ?? state.recording.site, request: row?.e.url, when: new Date(row?.t ?? state.recording.startedAt).toLocaleString(state.lang),
    tags: f.gtm?.map((tag) => (tag.evaluation ? `${tag.name}: ${tag.evaluation.why}` : tag.name)),
  }, m().ticket));
  return el("article", { class: `find ${f.severity}` },
    el("div", { class: "top" }, el("span", { class: `sevlab ${f.severity}`, text: upper(sev[f.severity]) }), where,
      row ? el("button", { class: "goto", type: "button", onclick: () => actions.showRow(row.key) }, t.showHit, icon("chev-r", "s")) : null),
    el("h4", { text: title }), rest ? el("p", { text: rest }) : null,
    gtmLines(f),
    fix ? el("div", { class: "fix" }, el("b", { text: t.fix }), ` ${fix}`) : null,
    f.severity === "info" ? null : aiLines(f),
    f.severity === "info" ? null : button(t.copyTicket, ticket, { cls: "linkbtn muted ticket" }));
}

function unselectedCard(keys) {
  const t = m().findings;
  if (!keys.length) return null;
  const names = keys.map((k) => PROVIDERS[k] ?? k);
  return el("article", { class: "find info" },
    el("div", { class: "top" }, el("span", { class: "sevlab info", text: upper(all().severity.info) }), el("span", { class: "where", text: t.whole })),
    el("h4", { text: t.unselectedTitle(names) }), el("p", { text: t.unselectedBody }),
    button(t.addPlatforms, () => keys.forEach((k) => actions.addPlatform(k)), { cls: "linkbtn" }));
}

export function findingsView(model) {
  const t = m().findings;
  if (state.live) return beforeStop(model);
  if (!state.recording) return el("div", { class: "before" }, el("p", { class: "p", text: t.before }));
  if (state.analysisError) return el("div", { class: "before" }, el("div", { class: "note danger", role: "alert" }, icon("warn"), el("span", { text: m().errors.analysis })));
  const a = actions.analysis();
  if (!a) return el("div", { class: "checking", role: "status" }, el("span", { class: "spinner" }), t.checking);
  const { problems, passed, unselected, counts } = findingCards(a, model);
  const list = state.findingsFilter && state.findingsFilter !== "ok" ? problems.filter((f) => f.severity === state.findingsFilter) : state.findingsFilter === "ok" ? [] : problems;
  // A fix several cards share (three events missing for the same reason) is written once, under the first.
  const fixShown = new Set();
  const cov = a.metrics?.coverage;
  let coverage = null;
  if (cov && cov.planned) {
    const { seen, total } = coverageOf(cov);
    const missing = (cov.events ?? []).filter((e) => e.bucket === "missing").map((e) => e.event);
    coverage = el("div", { class: "coverage" },
      el("div", { class: "row" }, el("span", {}, el("b", { text: t.coverage }), state.recording.plan?.name ? el("span", { class: "small", text: ` · ${state.recording.plan.name}` }) : null), el("span", { class: "small", text: t.seen(seen, total) })),
      el("div", { class: "bar" }, el("i", { style: { width: `${total ? Math.round((seen / total) * 100) : 0}%` } })),
      missing.length ? el("div", { class: "small", text: t.notReached(missing.join(", ")) }) : null);
  }
  const passedBtn = el("button", { class: "passed", type: "button", "aria-expanded": String(state.passedOpen), onclick: () => { state.passedOpen = !state.passedOpen; render(); } },
    icon("check"), t.checksPassed(passed.length), el("span", { class: "chev" }, icon(state.passedOpen ? "chev-d" : "chev-r", "s")));
  const passList = state.passedOpen ? el("ul", { class: "passlist" }, passed.map((f) => el("li", { text: `✓ ${firstSentence(f.detail)}` }))) : null;
  return el("div", { class: "findings", role: "region", "aria-label": m().tabs.findings },
    verdictBlock(a, counts),
    aiCard(a),
    diffCard(),
    list.map((f) => {
      // Info cards say what was seen; a fix (and the CLI's "re-run this journey") belongs to problems only.
      const fix = f.severity === "info" ? null : all().fix[f.check];
      const first = Boolean(fix) && !fixShown.has(fix);
      fixShown.add(fix);
      return findingCard(f, model, first);
    }),
    !state.findingsFilter || state.findingsFilter === "info" ? unselectedCard(unselected.filter((k) => !state.recording.blocked?.includes(k))) : null,
    !problems.length && !state.findingsFilter ? el("div", { class: "passed", text: t.none }) : null,
    passedBtn, passList, coverage,
    el("div", { class: "actions" },
      button(t.openReport, () => actions.openReport(), { cls: "btn primary lg block", ico: "ext" }),
      el("div", { class: "two" }, button(t.exportHtml, () => actions.exportHtml(), { cls: "btn", ico: "download" }), button(t.exportJson, () => actions.exportJson(), { cls: "btn", ico: "download" }), button(t.exportCsv, () => actions.exportCsv(), { cls: "btn", ico: "download" }), button(t.exportHar, () => actions.exportHar(), { cls: "btn", ico: "download" })),
      el("p", { class: "small", style: { textAlign: "center", margin: 0 }, text: t.exportNote })));
}

