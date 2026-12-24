// Reads a GTM container export (Admin → Export container) to name the tag and trigger
// behind a hit. Matching is deterministic: no API call and no AI model.

import { canonicalEvent, isConsentCommand } from "./checks.js";
import { messages } from "./i18n.js";

// GTM's built-in triggers have no entry in the export's trigger list. The two initialization ones are where a
// Google tag and a consent template usually sit.
const BUILT_IN_TRIGGERS = {
  2147479553: { name: "All Pages", type: "PAGEVIEW" },
  2147479573: { name: "Initialization - All Pages", type: "INIT" },
  2147479572: { name: "Consent Initialization - All Pages", type: "CONSENT_INIT" },
};
// The dataLayer events GTM raises for page triggers; the init script records them like any push.
export const PAGE_EVENTS = { PAGEVIEW: "gtm.js", DOM_READY: "gtm.dom", WINDOW_LOADED: "gtm.load", INIT: "gtm.init", CONSENT_INIT: "gtm.init_consent" };
// Triggers GTM evaluates from what happens in the page. Their events reach the dataLayer only
// while such a trigger is listening, so the dataLayer can confirm one but not rule it out.
export const PAGE_ACTION_EVENTS = {
  CLICK: "gtm.click", LINK_CLICK: "gtm.linkClick", FORM_SUBMIT: "gtm.formSubmit", FORM_SUBMISSION: "gtm.formSubmit", HISTORY_CHANGE: "gtm.historyChange",
  ELEMENT_VISIBILITY: "gtm.elementVisibility", TIMER: "gtm.timer", SCROLL_DEPTH: "gtm.scrollDepth", JS_ERROR: "gtm.pageError", YOU_TUBE_VIDEO: "gtm.video",
};
// Older exports write the custom event filter's operators in short form.
const SHORT_OPS = { _eq: "EQUALS", _cn: "CONTAINS", _sw: "STARTS_WITH", _ew: "ENDS_WITH", _re: "MATCH_REGEX", _lt: "LESS", _le: "LESS_OR_EQUALS", _gt: "GREATER", _ge: "GREATER_OR_EQUALS", _css: "CSS_SELECTOR", _um: "URL_MATCHES" };
const PAGE_VARIABLES = { "Page URL": "URL", "Page Path": "PATH", "Page Hostname": "HOST" };
const EVENT_PARAMS = ["eventName", "event_name", "event", "eventType", "standardEventName", "customEventName", "eventTypeStandard", "eventTypeCustom"];

/** A tag parameter list as a flat { key: value } map; nested lists and maps are kept as JSON text. */
function params(list = []) {
  const out = {};
  for (const p of list) out[p.key] = p.value ?? (p.list || p.map ? JSON.stringify(p.list ?? p.map) : undefined);
  return out;
}

/** Which platform a tag sends to, from its type or, for custom HTML and templates, from its code. */
function tagPlatform(tag, p) {
  if (tag.platform) return tag.platform;
  if (tag.type === "googtag" && /^(AW|DC)-/.test(p.tagId ?? "")) return "google_ads";
  if (["gaawe", "gaawc", "googtag"].includes(tag.type)) return "ga4";
  if (tag.type === "baut") return "microsoft_ads";
  if (["awct", "sp", "gclidw"].includes(tag.type)) return "google_ads";
  const text = `${tag.type} ${tag.name ?? ""} ${p.html ?? ""}`.toLowerCase();
  if (/fbq\(|facebook|meta pixel|\bmeta\b/.test(text)) return "meta";
  if (/ttq\.|tiktok/.test(text)) return "tiktok";
  if (/\brdt\(|reddit/.test(text)) return "reddit";
  if (/\b_tfa\b|taboola/.test(text)) return "taboola";
  if (/\bobapi\(|outbrain/.test(text)) return "outbrain";
  if (/\bamzn\(|amazon ad/.test(text)) return "amazon_ads";
  if (/\bym\(|yandex/.test(text)) return "yandex_metrica";
  if (/\bamplitude\b/.test(text)) return "amplitude";
  if (/\bmixpanel\b/.test(text)) return "mixpanel";
  if (/cdn\.segment\.com/.test(text)) return "segment";
  return null;
}

/** The event names a tag sends: its event parameter, a page_view for a GA4 config tag, or the names in fbq/ttq calls. */
function tagEvents(tag, p) {
  if (tag.type === "gaawc" || tag.type === "googtag") return ["page_view"];
  const names = EVENT_PARAMS.map((k) => p[k]).filter((v) => typeof v === "string" && v);
  // A conversion hit is named after its label; without a readable one the tag can be behind any conversion.
  if (tag.type === "awct") names.push(p.conversionLabel && !p.conversionLabel.includes("{{") ? `conversion:${p.conversionLabel}` : "conversion");
  if (tag.type === "baut" && p.eventType === "PAGE_LOAD") return ["pageLoad"];
  for (const m of String(p.html ?? "").matchAll(/(?:fbq|ttq)\s*(?:\(\s*['"](?:track|trackCustom)['"]\s*,|\.track\s*\()\s*['"]([^'"]+)['"]/g)) names.push(m[1]);
  for (const m of String(p.html ?? "").matchAll(/(?:\b(?:rdt|obApi)\s*\(\s*['"]track['"]|\bamzn\s*\(\s*['"]trackEvent['"]|\bym\s*\(\s*\d+\s*,\s*['"]reachGoal['"])\s*,\s*['"]([^'"]+)['"]/g)) names.push(m[1]);
  if (/fbq\s*\(\s*['"]init['"]/.test(p.html ?? "") || /ttq\.page\s*\(/.test(p.html ?? "")) names.push("PageView", "Pageview");
  return names;
}

/** The custom event names a trigger fires on, from its "Event name equals …" filter. */
function triggerEvents(trigger) {
  return (trigger?.customEventFilter ?? []).flatMap((f) => {
    const { arg1, negate } = params(f.parameter);
    if (!arg1 || negate === "true") return [];
    // "^(add_to_cart|purchase)$" is a list of names, the usual way one trigger serves several events.
    const list = (SHORT_OPS[f.type] ?? f.type) === "MATCH_REGEX" && /^\^?\(?(\w+(?:\|\w+)*)\)?\$?$/.exec(arg1);
    return list ? list[1].split("|") : [arg1];
  });
}

function describeTrigger(id, byId) {
  const t = byId.get(String(id)) ?? BUILT_IN_TRIGGERS[id];
  if (!t) return { id: String(id), name: `#${id}`, type: "unknown" };
  const events = triggerEvents(t);
  return { id: String(id), name: t.name, type: t.type, ...(events.length ? { event: events.join(", ") } : {}) };
}

/**
 * The tags in a container export with their platform, events and triggers.
 * @returns {{ id: string, name: string, type: string, platform: string|null, events: string[], paused: boolean, consent: string[], triggers: any[], blocking: any[] }[]}
 */
export function containerTags(container) {
  const v = container?.containerVersion ?? container ?? {};
  const byId = new Map((v.trigger ?? []).map((t) => [String(t.triggerId), t]));
  return (v.tag ?? []).map((tag) => {
    const p = params(tag.parameter);
    const triggers = (tag.firingTriggerId ?? []).map((id) => describeTrigger(id, byId));
    let events = tagEvents(tag, p);
    // An event name taken from a variable such as {{Event}} is whatever the trigger's custom event is.
    if (events.some((e) => /^\{\{.+\}\}$/.test(e))) events = [...events.filter((e) => !/^\{\{.+\}\}$/.test(e)), ...triggers.flatMap((t) => (t.event ? t.event.split(", ") : []))];
    const cs = tag.consentSettings;
    return {
      id: String(tag.tagId ?? ""),
      name: tag.name,
      type: tag.type,
      platform: tagPlatform(tag, p),
      events,
      paused: tag.paused === true,
      consent: cs?.consentStatus === "NEEDED" ? (cs.consentType?.list ?? []).map((x) => x.value).filter(Boolean) : [],
      triggers,
      blocking: (tag.blockingTriggerId ?? []).map((id) => describeTrigger(id, byId)),
    };
  });
}

/** The tags in the container that send an event to a platform. */
export function tagsForEvent(tags, platform, event) {
  const want = canonicalEvent(event);
  return tags.filter((t) => t.platform === platform && t.events.some((e) => canonicalEvent(e) === want || (platform === "google_ads" && e === "conversion" && /^conversion(:|$)/.test(event))));
}

/** The event name and data a push adds to GTM's data model: an object as it is, a gtag() call as its event and eventModel. */
function pushModel(value) {
  if (Array.isArray(value)) return value[0] === "event" && typeof value[1] === "string" ? { event: value[1], data: { event: value[1], eventModel: value[2] ?? {} } } : null;
  if (value && typeof value === "object") return { event: typeof value.event === "string" ? value.event : undefined, data: value };
  return null;
}

/** Merges a push into the running data layer the way GTM's version 2 model does: objects and arrays merge key by key, so a value persists until it is overwritten or cleared with null. */
function merge(state, push) {
  for (const [k, v] of Object.entries(push)) {
    const same = v && typeof v === "object" && state[k] && typeof state[k] === "object" && Array.isArray(v) === Array.isArray(state[k]);
    if (same) merge(state[k], v);
    else state[k] = v && typeof v === "object" ? structuredClone(v) : v;
  }
  return state;
}

/** A value from the data layer by dot path, as a Data Layer Variable reads it; version 1 reads the key as it is. */
function readPath(state, name, version) {
  if (String(version) === "1") return state[name];
  const value = String(name).split(".").reduce((v, k) => (v && typeof v === "object" ? v[k] : undefined), state);
  // GTM's own pushes use dotted keys ("gtm.triggers"), which its model reads by the same path.
  return value === undefined && Object.hasOwn(state, name) ? state[name] : value;
}

/** A part of the page address at the push, or undefined when it is not a valid address. */
function urlPart(url, component) {
  try {
    const u = new URL(url);
    return { URL: u.href, PATH: u.pathname, HOST: u.hostname, PROTOCOL: u.protocol.replace(":", ""), PORT: u.port, FRAGMENT: u.hash.replace("#", ""), QUERY: u.search.replace("?", "") }[component];
  } catch {
    return undefined;
  }
}

/**
 * The value of one GTM variable at a push: { value, field } when the dataLayer can give it, where `field` is how the
 * report names it (a Data Layer Variable by its path), or { unknown: name } when only the page could tell.
 */
function resolveVariable(name, ctx, variables) {
  if (name === "_event" || name === "Event") return { value: ctx.event, field: "event" };
  if (PAGE_VARIABLES[name]) return ctx.url ? { value: urlPart(ctx.url, PAGE_VARIABLES[name]), field: name } : { unknown: name };
  const v = variables.find((x) => x.name === name);
  const p = params(v?.parameter);
  if (v?.type === "v" && p.name) {
    const value = readPath(ctx.state, p.name, p.dataLayerVersion ?? "2");
    // A Data Layer Variable can carry a default for a key nobody pushed.
    return { value: value === undefined && String(p.setDefaultValue) === "true" ? p.defaultValue : value, field: p.name };
  }
  if (v?.type === "c") return { value: p.value, field: name };
  if (v?.type === "u" && ctx.url && !p.customUrlSource) {
    if (p.component === "QUERY" && p.queryKey) {
      try { return { value: new URL(ctx.url).searchParams.get(p.queryKey) ?? undefined, field: name }; } catch { return { unknown: name }; }
    }
    const value = urlPart(ctx.url, p.component ?? "URL");
    return { value: p.component === "HOST" && p.stripWww === "true" ? value?.replace(/^www\./, "") : value, field: name };
  }
  return { unknown: name };
}

/** A condition argument with its {{variables}} filled in; a lone reference keeps the value's type. */
function resolveArg(text, ctx, variables) {
  const whole = /^\{\{(.+)\}\}$/.exec(String(text ?? ""));
  if (whole) return resolveVariable(whole[1], ctx, variables);
  let unknown = null;
  const value = String(text ?? "").replace(/\{\{(.+?)\}\}/g, (_, n) => {
    const r = resolveVariable(n, ctx, variables);
    if (r.unknown) unknown = r.unknown;
    return r.value ?? "";
  });
  return unknown ? { unknown } : { value, field: String(text ?? "") };
}

/** GTM's comparison for one condition type: true, false, or "unknown" for the ones only the page can answer. */
function compare(type, a, b, ignoreCase) {
  const s = (v) => (ignoreCase ? String(v ?? "").toLowerCase() : String(v ?? ""));
  const n = (v) => (v === "" || v === null || v === undefined || typeof v === "object" ? NaN : Number(v));
  switch (type) {
    case "EQUALS": return s(a) === s(b);
    case "CONTAINS": return s(a).includes(s(b));
    case "STARTS_WITH": return s(a).startsWith(s(b));
    case "ENDS_WITH": return s(a).endsWith(s(b));
    case "MATCH_REGEX":
      try {
        return new RegExp(String(b ?? ""), ignoreCase ? "i" : "").test(String(a ?? ""));
      } catch {
        return "unknown";
      }
    case "LESS": return n(a) < n(b);
    case "LESS_OR_EQUALS": return n(a) <= n(b);
    case "GREATER": return n(a) > n(b);
    case "GREATER_OR_EQUALS": return n(a) >= n(b);
    default: return "unknown";
  }
}

/** A value as the reason shows it: numbers bare, text quoted, objects as JSON. */
const show = (v, m) => (v === undefined || v === null ? m.nothing : typeof v === "object" ? JSON.stringify(v) : typeof v === "string" && !/^-?\d+(\.\d+)?$/.test(v) ? `"${v}"` : String(v));

/** One trigger condition at a push: { ok: true | false | "unknown", reason }, with the reason the report shows when it is not met. */
function condition(c, ctx, variables, trigger, m) {
  const type = SHORT_OPS[c.type] ?? c.type;
  const p = params(c.parameter);
  if (!m.ops[type]) return { ok: "unknown", reason: m.conditionType(trigger, type) };
  const a = resolveArg(p.arg0, ctx, variables);
  const b = resolveArg(p.arg1, ctx, variables);
  const unknown = a.unknown ?? b.unknown;
  if (unknown) return { ok: "unknown", reason: m.conditionUnknown(trigger, unknown) };
  const negate = String(p.negate) === "true";
  let ok = compare(type, a.value, b.value, String(p.ignore_case) === "true");
  if (ok === "unknown") return { ok, reason: m.conditionType(trigger, type) };
  if (negate) ok = !ok;
  return { ok, reason: ok ? "" : m.condition(trigger, a.field, m.ops[type], show(b.value, m), show(a.value, m), negate) };
}

/**
 * Whether a GTM trigger fired in a journey, judged from the recorded dataLayer pushes alone.
 * @param {any} trigger A trigger from the container export.
 * @param {{ value: any, url?: string }[]} pushes The run's dataLayerLog entries, in order.
 * @param {any[]} [variables] The export's variable list, for conditions that read Data Layer Variables.
 * @returns {{ fired: true | false | "unknown", reason: string, matched?: number, matches?: number[], misses?: { at: number, reason: string, unknown: boolean }[] }}
 *   `matches` are the indexes of the pushes it fired on (a page trigger fires once per page), `matched` the first of
 *   them; `misses` the pushes that carried its event but did not meet its conditions, with the condition that failed.
 */
export function evaluateTrigger(trigger, pushes, variables = [], lang = "en") {
  const m = messages(lang).gtm;
  const name = trigger?.name ?? "?";
  const type = trigger?.type ?? "unknown";
  const custom = type === "CUSTOM_EVENT";
  const event = PAGE_EVENTS[type] ?? PAGE_ACTION_EVENTS[type];
  if (!custom && !event) return { fired: "unknown", reason: m.unknownType(name, type) };
  const state = {};
  let seen = false;
  let failed = null;
  let unknown = null;
  const matches = [];
  const misses = [];
  let firedOn = null;
  for (let i = 0; i < pushes.length; i++) {
    const model = pushModel(pushes[i]?.value);
    if (!model) continue;
    merge(state, model.data);
    const ctx = { event: model.event, state, url: pushes[i].url };
    // The event conditions decide whether the push concerns this trigger at all; the filter decides whether it fires.
    const events = custom ? (trigger.customEventFilter ?? []).map((c) => condition(c, ctx, variables, name, m)) : [{ ok: model.event === event }];
    if (events.some((r) => r.ok === false)) continue;
    const vague = events.find((r) => r.ok === "unknown");
    if (vague) {
      misses.push({ at: i, reason: vague.reason, unknown: true });
      unknown ??= vague;
      continue;
    }
    seen = true;
    const result = (trigger.filter ?? []).map((c) => condition(c, ctx, variables, name, m)).find((r) => r.ok !== true);
    if (!result) {
      firedOn ??= model.event ?? event;
      matches.push(i);
    } else {
      misses.push({ at: i, reason: result.reason, unknown: result.ok === "unknown" });
      if (result.ok === "unknown") unknown ??= result;
      else failed ??= result;
    }
  }
  if (matches.length) return { fired: true, reason: m.triggerFired(name, firedOn), matched: matches[0], matches, misses };
  if (unknown) return { fired: "unknown", reason: unknown.reason, misses };
  if (failed) return { fired: false, reason: failed.reason, misses };
  if (PAGE_ACTION_EVENTS[type] && !seen) return { fired: "unknown", reason: m.pageTrigger(name, type.toLowerCase().replace(/_/g, " ")) };
  if (PAGE_EVENTS[type] && !seen) return { fired: false, reason: m.noPageEvent(name, event) };
  return { fired: false, reason: m.noPush(triggerEvents(trigger).join(", ") || event || name) };
}

/** The Consent Mode state after the pushes up to and including `upTo`; a type nobody set is not denied. */
function consentAt(pushes, upTo) {
  const state = {};
  for (const e of pushes.slice(0, upTo + 1)) if (isConsentCommand(e, "default") || isConsentCommand(e, "update")) Object.assign(state, e.value[2] ?? {});
  return state;
}

/** Why one tag did or did not fire: its pause state, its triggers, its exceptions and its consent needs, in that order. */
function evaluateTag(tag, byId, pushes, variables, m, lang) {
  if (tag.paused) return { fired: false, why: m.paused };
  if (!tag.triggers.length) return { fired: false, why: m.noTrigger };
  const raw = (t) => byId.get(String(t.id)) ?? (BUILT_IN_TRIGGERS[t.id] ? { ...BUILT_IN_TRIGGERS[t.id], triggerId: t.id } : null);
  const evaluate = (t) => (raw(t) ? evaluateTrigger(raw(t), pushes, variables, lang) : { fired: "unknown", reason: m.missingTrigger(t.name) });
  const results = tag.triggers.map(evaluate);
  const hit = results.find((r) => r.fired === true);
  if (!hit) {
    const vague = results.find((r) => r.fired === "unknown");
    return vague ? { fired: "unknown", why: vague.reason } : { fired: false, why: results.map((r) => r.reason).join("; ") };
  }
  // Every push a trigger fired on is a chance for the tag: a page trigger fires again on the next page, where consent
  // may have been given since. An exception only stops the tag on the push it fires on itself.
  const exceptions = tag.blocking.map((b) => ({ name: b.name, result: evaluate(b) }));
  const chances = [...new Set(results.flatMap((r) => (r.fired === true ? r.matches ?? [r.matched] : [])))].sort((a, b) => a - b);
  let why = null;
  for (const at of chances) {
    const blocked = exceptions.find((x) => x.result.fired === true && (x.result.matches ?? [x.result.matched]).includes(at));
    const consent = consentAt(pushes, at);
    const denied = blocked ? null : tag.consent.find((type) => consent[type] === "denied");
    if (!blocked && !denied) return { fired: true, why: m.fired };
    why ??= blocked ? m.blocked(blocked.name) : m.consentDenied(denied);
  }
  return { fired: false, why };
}

/**
 * What each dataLayer push did in the container: Map of push index to [{ name, platform, fired, why }], the tags whose
 * trigger the push carried the event of. fired: true, false (a condition failed, an exception, denied consent, paused)
 * or "unknown" (only the page can tell). Tags the push had nothing to do with are left out.
 */
export function tagsByPush(container, pushes, lang = "en") {
  const m = messages(lang).gtm;
  const v = container?.containerVersion ?? container ?? {};
  const byId = new Map((v.trigger ?? []).map((t) => [String(t.triggerId), t]));
  const cache = new Map();
  const evaluate = ({ id }) => {
    if (!cache.has(id)) {
      const raw = byId.get(id) ?? BUILT_IN_TRIGGERS[id];
      cache.set(id, raw ? evaluateTrigger(raw, pushes, v.variable ?? [], lang) : { fired: "unknown", reason: "" });
    }
    return cache.get(id);
  };
  const out = new Map();
  const add = (at, entry) => out.set(at, [...(out.get(at) ?? []), entry]);
  for (const tag of containerTags(container)) {
    const results = tag.triggers.map(evaluate);
    const fired = new Set(results.flatMap((r) => r.matches ?? []));
    const base = { name: tag.name, platform: tag.platform };
    for (const at of fired) {
      const blocked = tag.blocking.find((b) => evaluate(b).matches?.includes(at));
      const consent = consentAt(pushes, at);
      const denied = tag.consent.find((type) => consent[type] === "denied");
      const why = tag.paused ? m.paused : blocked ? m.blocked(blocked.name) : denied ? m.consentDenied(denied) : null;
      add(at, { ...base, fired: !why, why: why ?? m.fired });
    }
    const missed = new Map();
    for (const x of results.flatMap((r) => r.misses ?? [])) if (!fired.has(x.at) && !missed.has(x.at)) missed.set(x.at, x);
    for (const [at, x] of missed) add(at, { ...base, fired: x.unknown && !tag.paused ? "unknown" : false, why: tag.paused ? m.paused : x.reason });
  }
  return out;
}

/** The parts of a container export the functions here read, so a stored copy does not carry its templates and folders. */
export function slimContainer(container) {
  const v = container?.containerVersion ?? container ?? {};
  const pick = (list, keys) => (list ?? []).map((x) => Object.fromEntries(keys.filter((k) => x[k] !== undefined).map((k) => [k, x[k]])));
  return {
    containerVersion: {
      ...(v.container?.publicId ? { container: { publicId: v.container.publicId } } : {}),
      tag: pick(v.tag, ["tagId", "name", "type", "parameter", "firingTriggerId", "blockingTriggerId", "paused", "consentSettings"]),
      trigger: pick(v.trigger, ["triggerId", "name", "type", "customEventFilter", "filter"]),
      variable: pick(v.variable, ["variableId", "name", "type", "parameter"]),
    },
  };
}

/**
 * Adds `evaluation: { fired, why }` to each tag in `finding.gtm`, judged from the run's dataLayer pushes:
 * whether the tag's triggers fired, whether an exception blocked it, and whether consent allowed it.
 */
export function explainTags(finding, run, container, lang = "en") {
  const m = messages(lang).gtm;
  const v = container?.containerVersion ?? container ?? {};
  const byId = new Map((v.trigger ?? []).map((t) => [String(t.triggerId), t]));
  for (const tag of finding.gtm ?? []) tag.evaluation = evaluateTag(tag, byId, run?.dataLayerLog ?? [], v.variable ?? [], m, lang);
  return finding;
}

/**
 * Adds `gtm` to each finding about one platform event: the tags that send it, or an empty list when none does.
 * With `runs`, each tag also says whether it should have fired in the finding's journey, and why not.
 */
export function annotateFindings(findings, container, runs, { lang = "en" } = {}) {
  if (!container) return findings;
  const tags = containerTags(container);
  if (!tags.length) return findings;
  for (const f of findings) {
    if (!f.platform || !f.event || f.severity === "ok") continue;
    const senders = tagsForEvent(tags, f.platform, f.event);
    // A published container has tags whose platform can't be told, so finding none there proves nothing.
    if (!senders.length && container.published) continue;
    f.gtm = senders.map(({ name, type, paused, consent, triggers, blocking }) => ({ name, type, paused, consent, triggers, blocking }));
    const run = runs?.find((r) => r.journeyId === f.journey && r.viewport === f.viewport);
    if (run) explainTags(f, run, container, lang);
  }
  return findings;
}
