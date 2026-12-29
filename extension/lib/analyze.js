// The checks and the report for one recording, with the same functions src/audit.js calls for a CLI run: checkRun,
// annotateFindings, planCheck, computeMetrics and renderHtml. No model is called; the findings are deterministic. An
// explanation the person asked a model for (lib/ai.js) comes in as { ai, explain } and only adds text next to them.
import { checkRun, planCheck, summarize, groupFindings } from "../core/checks.js";
import { annotateFindings, slimContainer } from "../core/gtm.js";
import { fromPublished, isListener, readPublished } from "../core/gtm-published.js";
import { compareEvents, compareRuns } from "../core/compare.js";
import { computeMetrics } from "../core/metrics.js";
import { messages } from "../core/i18n.js";
import { verdictHeadline, VERSION } from "../core/report-shared.js";
import { renderHtml } from "../core/html/shell.js";
import { redactRun } from "./run.js";

/** A plan file's content as a plan, or an error message key. Only the shape the checks read is checked here. */
export function readPlan(text) {
  let plan;
  try {
    plan = JSON.parse(text);
  } catch {
    return { error: "planInvalid" };
  }
  if (!plan || typeof plan !== "object" || !Array.isArray(plan.events) || plan.events.some((e) => !e || typeof e.name !== "string")) return { error: "planInvalid" };
  return { plan };
}

/** A Tag Manager container export as { id, tags, container } with only the parts the checks read, or an error message key. */
export function readContainer(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { error: "gtmInvalid" };
  }
  const v = data?.containerVersion;
  if (!Array.isArray(v?.tag) || v.tag.some((t) => !t || typeof t.type !== "string")) return { error: "gtmInvalid" };
  if (v.container?.usageContext?.some((c) => /server/i.test(c))) return { error: "gtmServer" };
  return { id: v.container?.publicId ?? null, tags: v.tag.length, container: slimContainer(data) };
}

/** A gtm.js script as { id, tags, version, container }, or an error message key. id: the one it was loaded with. */
export function readLiveContainer(text, id) {
  const container = readPublished(text);
  if (!container) return { error: "gtmReadFailed" };
  return { id, version: container.version, tags: container.tags.filter((t) => !isListener(t)).length, container };
}

/** A stored container in the form the checks read: an export as it is, a published one named in `lang`. */
let liveCache = { data: null, lang: null, container: null };
export function containerOf(entry, lang) {
  const data = entry?.container ?? null;
  if (!data?.published) return data;
  if (liveCache.data !== data || liveCache.lang !== lang) liveCache = { data, lang, container: fromPublished(data, lang) };
  return liveCache.container;
}

/**
 * Two recordings compared, the earlier first; each is { run, findings, planCheck } as analyze() gives them.
 * Returns { fixed, new, gone, added, params }: the problems by check, and what the events did.
 */
export function compareRecordings(before, after) {
  const { fixed, new: added } = compareRuns({ id: "", capture: { findings: before.findings } }, { findings: after.findings });
  return { fixed, new: added, ...compareEvents(before.run, after.run) };
}

/**
 * Findings, counts, metrics and the verdict for a run, as { findings, counts, metrics, verdict, planCheck }.
 * plan: the measurement plan or null. gtm: a container export, whose tags the findings then name, or null.
 */
export function analyze(run, { plan = null, gtm = null, lang = "en" } = {}) {
  const usedPlan = plan ?? { events: [] };
  const findings = annotateFindings(checkRun(usedPlan, run, { lang }), gtm, [run], { lang });
  const metrics = computeMetrics({ plan: usedPlan, runs: [run], findings });
  return {
    findings,
    counts: summarize(groupFindings(findings)),
    metrics,
    verdict: verdictHeadline({ findings, runs: [run], metrics, lang }),
    planCheck: plan ? planCheck(plan, [run], findings) : null,
  };
}

/** The report object renderHtml takes, for one recording. */
export function reportOf(run, { plan = null, gtm = null, lang = "en", site, generatedAt = new Date(), ai = null, explain = null }) {
  const { findings, metrics, planCheck: check } = analyze(run, { plan, gtm, lang });
  const host = (() => { try { return new URL(site).hostname; } catch { return String(site); } })();
  return {
    title: messages(lang).ui.title(host), site: host, ai,
    generatedAt: generatedAt.toISOString().slice(0, 16).replace("T", " ") + " UTC",
    findings, explained: explain?.(findings) ?? null, runs: [run], plan: plan ?? { events: [] }, lang, branding: true,
    against: null, planCheck: check, changes: null, planChanges: null, consentScenarios: null, brand: null, metrics, trend: null,
  };
}

/** The HTML report. redacted: true for an exported file, false for the report tab, which stays on this computer. */
export function reportHtml(run, opts, { redacted = false } = {}) {
  return renderHtml(reportOf(redacted ? redactRun(run) : run, opts));
}

/**
 * capture.json in the format src/audit.js writes, with user data redacted, so `aitd` can read it like one of its own.
 * config.source marks where it came from.
 */
export function captureJson(run, { plan = null, lang = "en", site, extensionVersion, ai = null, explain = null }) {
  const safe = redactRun(run);
  const { findings, metrics } = analyze(safe, { plan, lang });
  return JSON.stringify({
    version: VERSION,
    ai,
    config: { site, source: "extension", extension_version: extensionVersion, language: lang, plan: plan ?? undefined },
    runs: [safe],
    findings,
    explained: explain?.(findings) ?? null,
    metrics,
  }, null, 2);
}
