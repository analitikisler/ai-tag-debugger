import { readFile } from "node:fs/promises";
import path from "node:path";
import { compareRuns, routes } from "./compare.js";
import { messages } from "./i18n.js";
import { changeLabel } from "./report-shared.js";
import { ownerOf } from "./verify.js";
import { PLAN_FILE, listPlanIds, listRunIds, plansDir, runsDir } from "./workspace.js";

export { compareRuns };

const readJson = (file) => readFile(file, "utf8").then(JSON.parse).catch(() => null);

/** The site's newest saved run before this one, with its capture and plan check, or null. */
export async function previousRun(dataDir, site, before = null) {
  const ids = (await listRunIds(dataDir, site)).filter((id) => !before || id < before);
  for (const id of ids.reverse()) {
    const dir = path.join(runsDir(dataDir, site), id);
    const capture = await readJson(path.join(dir, "capture.json"));
    if (capture) return { id, capture, planCheck: await readJson(path.join(dir, "plan-check.json")) };
  }
  return null;
}

const HINT_SCAN = 10;

/**
 * The pages each journey visited the last time it completed on this site, so a repeat run can start from a
 * known route: Map of "journeyId|viewport" to { goal, pages }. A run only counts for the same goal, since
 * "custom" and the like are reused for different goals, and only if it recorded its goal (older runs didn't).
 */
export async function routeHints(dataDir, site) {
  const hints = new Map();
  let read = 0;
  // The folder is listed once and only each run's capture is read, newest first, up to HINT_SCAN runs that have one.
  for (const id of (await listRunIds(dataDir, site)).reverse()) {
    if (read >= HINT_SCAN) break;
    const capture = await readJson(path.join(runsDir(dataDir, site), id, "capture.json"));
    if (!capture) continue;
    read += 1;
    for (const [k, r] of routes(capture.runs, true)) if (!hints.has(k)) hints.set(k, { goal: r.goal, pages: r.pages });
  }
  return hints;
}

/**
 * The "since last run" diff for a site's newest saved run, as the report showed it: that run compared
 * with the one before. Returns { run: null } when nothing is saved, else { run, ...compareRuns() }.
 * Shared by anything that reports the diff outside the report (MCP, alerts).
 */
export async function sinceLastRun(dataDir, site) {
  const latest = await previousRun(dataDir, site);
  if (!latest) return { run: null, previous: null };
  const saved = latest.capture.changes;
  if (saved) return { run: latest.id, ...saved };
  const prev = await previousRun(dataDir, site, latest.id);
  return { run: latest.id, ...compareRuns(prev, { findings: latest.capture.findings ?? [], planCheck: latest.planCheck, runs: latest.capture.runs }) };
}

/**
 * The diff as plain lines: a headline, then one line per fixed and new problem. A fixed item says what
 * it "was", since its text is the old state; a new one carries its severity (or plan bucket) and owner,
 * so a lost purchase reads differently from an unplanned event.
 */
export function changesLines(ch, lang = "en") {
  const m = messages(lang);
  if (!ch.run) return [m.ui.noSavedRun];
  if (!ch.previous) return [m.ui.noPreviousRun];
  const label = changeLabel;
  const why = (c, bucket) => (ch.mode === "findings" ? c.detail : m.ui.bucket[bucket]);
  const tag = (c) => (ch.mode === "findings" ? m.severity[c.severity] ?? "" : m.ui.bucket[c.bucket]);
  return [
    `${m.ui.changesLine(ch)}. ${m.ui.changesLead(ch.previous, ch.mode)} (${ch.run}).`,
    ...ch.fixed.map((c) => `- ${m.ui.changeFixed}: ${label(c)} (${m.ui.history.fixedWas}: ${why(c, c.was)})`),
    ...ch.new.map((c) => `- ${m.ui.changeNew}: ${[label(c), tag(c), ch.mode === "findings" ? c.detail : "", c.check ? m.ui.owners[ownerOf(c)] : ""].filter(Boolean).join(" · ")}`),
    ...(ch.routes?.length ? [m.ui.routeChanged(ch.routes.map((r) => `${r.journeyId} (${r.viewport})`).join(", "))] : []),
  ];
}

const planKey = (e) => [e.platform ?? "ga4", e.name].join("|");
const sortedList = (v) => JSON.stringify([...(v ?? [])].sort());

/** What differs for an event kept in both plans: its required parameters, parameter list or journeys, as keys of ui.planChangeWhat. */
function eventChanges(a, b) {
  const out = [];
  if (sortedList(a.required_params) !== sortedList(b.required_params)) out.push("required_params");
  if (sortedList(Object.keys(a.parameters ?? {})) !== sortedList(Object.keys(b.parameters ?? {}))) out.push("parameters");
  if (sortedList(a.journeys) !== sortedList(b.journeys)) out.push("journeys");
  return out;
}

/**
 * How a plan differs from the version before it: events added, removed and changed.
 * Returns null when there is no earlier version, else { previous, added, removed, changed, same }.
 */
export function comparePlans(prevPlan, plan, previousId = null) {
  if (!prevPlan || !plan) return null;
  const before = new Map((prevPlan.events ?? []).map((e) => [planKey(e), e]));
  const now = new Map((plan.events ?? []).map((e) => [planKey(e), e]));
  const label = (e) => ({ platform: e.platform ?? "ga4", event: e.name });
  const added = [...now].filter(([k]) => !before.has(k)).map(([, e]) => label(e));
  const removed = [...before].filter(([k]) => !now.has(k)).map(([, e]) => label(e));
  const changed = [...now].filter(([k]) => before.has(k)).map(([k, e]) => ({ ...label(e), what: eventChanges(before.get(k), e) })).filter((c) => c.what.length);
  return { previous: previousId, added, removed, changed, same: !added.length && !removed.length && !changed.length };
}

/** The saved plan right before `planId` for the site, compared with `plan`; null for the first version or an unsaved plan. */
export async function previousPlanChanges(dataDir, site, planId, plan) {
  if (!planId) return null;
  const ids = await listPlanIds(dataDir, site);
  const prevId = ids.filter((id) => id < planId).at(-1);
  if (!prevId) return null;
  const prevPlan = await readJson(path.join(plansDir(dataDir, site), prevId, PLAN_FILE));
  return comparePlans(prevPlan, plan, prevId);
}
