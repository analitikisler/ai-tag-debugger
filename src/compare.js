// Compares two runs of a site: findings fixed and new, plan coverage, routes, and which events are no longer sent.
// No file access, so the Chrome extension compares its recordings with the same code; changes.js adds the saved runs.
import { canonicalEvent } from "./checks.js";

const PROBLEMS = new Set(["broken", "risk", "warning"]);
const PLAN_PROBLEMS = new Set(["missing", "missing_params", "wrong_values"]);

/** One entry per problem, keyed so the same problem matches across runs whatever its wording. */
function findingProblems(findings = []) {
  const out = new Map();
  for (const f of findings) {
    if (!PROBLEMS.has(f.severity)) continue;
    const k = [f.check, f.platform ?? "", f.event ?? ""].join("|");
    if (!out.has(k)) out.set(k, { check: f.check, platform: f.platform ?? null, event: f.event ?? null, severity: f.severity, detail: f.detail });
  }
  return out;
}

function planProblems(pc) {
  const out = new Map();
  for (const e of pc?.events ?? []) out.set(`${e.platform}|${e.event}`, { platform: e.platform, event: e.event, bucket: e.bucket });
  return out;
}

/** The pages one run visited, in order, one entry per journey and viewport. Null when it recorded none (older runs). */
export function routes(runs = [], completedOnly = false) {
  const out = new Map();
  for (const r of runs) {
    if (completedOnly && (!r.completed || !r.goal)) continue;
    const pages = [];
    for (const s of r.steps ?? []) if (s.pagePath && pages.at(-1) !== s.pagePath) pages.push(s.pagePath);
    if (pages.length) out.set(`${r.journeyId}|${r.viewport}`, { journeyId: r.journeyId, viewport: r.viewport, goal: r.goal, pages });
  }
  return out;
}

/** Journeys whose route through the site differs from the previous run: [{ journeyId, viewport, before, after }]. */
function compareRoutes(prevRuns, runs) {
  const before = routes(prevRuns);
  const out = [];
  for (const [k, now] of routes(runs)) {
    const was = before.get(k);
    if (was && was.pages.join("\n") !== now.pages.join("\n")) out.push({ journeyId: now.journeyId, viewport: now.viewport, before: was.pages, after: now.pages });
  }
  return out;
}

/**
 * What changed since the previous run of the same site. Compares plan coverage when both runs were
 * checked against a plan, and the health findings otherwise.
 * Returns { previous: null } when there is no earlier run, else
 * { previous, mode: "plan" | "findings", fixed: [...], new: [...] }.
 */
export function compareRuns(prev, { findings, planCheck = null, runs = [] }) {
  if (!prev) return { previous: null };
  const routeChanges = compareRoutes(prev.capture?.runs, runs);
  const base = compareFindings(prev, { findings, planCheck });
  return routeChanges.length ? { ...base, routes: routeChanges } : base;
}

function compareFindings(prev, { findings, planCheck }) {
  if (planCheck && prev.planCheck) {
    const before = planProblems(prev.planCheck);
    const now = planProblems(planCheck);
    const fixed = [];
    const added = [];
    for (const [k, e] of now) {
      const was = before.get(k)?.bucket;
      if (e.bucket === "implemented" && PLAN_PROBLEMS.has(was)) fixed.push({ ...e, was });
      if (PLAN_PROBLEMS.has(e.bucket) && !PLAN_PROBLEMS.has(was)) added.push({ ...e, was: was ?? null });
    }
    return { previous: prev.id, mode: "plan", fixed, new: added };
  }
  const before = findingProblems(prev.capture?.findings);
  const now = findingProblems(findings);
  return {
    previous: prev.id,
    mode: "findings",
    fixed: [...before].filter(([k]) => !now.has(k)).map(([, f]) => f),
    new: [...now].filter(([k]) => !before.has(k)).map(([, f]) => f),
  };
}

const pagesOf = (run) => new Set([...(run.steps ?? []).map((s) => s.url), ...(run.hits ?? []).map((h) => h.pageUrl)].map((url) => {
  try { return new URL(url).pathname.replace(/(.)\/$/, "$1"); } catch { return null; }
}).filter(Boolean));

/** One entry per platform, tracking ID and event: where it was sent from and the parameters every send of it carried. */
function eventsOf(run) {
  const out = new Map();
  for (const h of run.hits ?? []) {
    const k = [h.platform, h.id ?? "", canonicalEvent(h.name)].join("|");
    const params = [...Object.keys(h.params ?? {}), ...(h.items?.length ? ["items"] : [])];
    const e = out.get(k) ?? { platform: h.platform, id: h.id ?? null, event: h.name, count: 0, pages: new Set(), params: new Set(params), any: new Set() };
    e.count += 1;
    for (const p of pagesOf({ hits: [h] })) e.pages.add(p);
    for (const p of e.params) if (!params.includes(p)) e.params.delete(p);
    for (const p of params) e.any.add(p);
    out.set(k, e);
  }
  return out;
}

/**
 * The events of two runs compared: { gone, added, params }. gone: events only the earlier run sent, with visited:
 * false when the later run never opened a page they came from, so nothing says they stopped. params: events both sent,
 * with the parameters every earlier send had and no later one has.
 */
export function compareEvents(before, after) {
  const was = eventsOf(before);
  const now = eventsOf(after);
  const pages = pagesOf(after);
  const label = ({ platform, id, event }) => ({ platform, id, event });
  return {
    gone: [...was].filter(([k]) => !now.has(k)).map(([, e]) => ({ ...label(e), count: e.count, visited: !e.pages.size || [...e.pages].some((p) => pages.has(p)) })),
    added: [...now].filter(([k]) => !was.has(k)).map(([, e]) => ({ ...label(e), count: e.count })),
    params: [...now].filter(([k]) => was.has(k)).map(([k, e]) => ({ ...label(e), lost: [...was.get(k).params].filter((p) => !e.any.has(p)) })).filter((e) => e.lost.length),
  };
}
