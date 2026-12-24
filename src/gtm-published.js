// Reads a published web container (gtm.js) the way src/gtm.js reads an export, so the tags behind a hit can be named
// without anyone exporting anything. The script carries its tags, variables, conditions and rules as JSON. Google
// documents none of it: each form handled here was read off live containers in December 2026, and one that is not
// known becomes a condition that "can't be evaluated", never a wrong answer. The script is only read, never run.
//
// A published container holds no names: tags and triggers are named after what they do.
import { PAGE_ACTION_EVENTS, PAGE_EVENTS } from "./gtm.js";
import { messages } from "./i18n.js";

const MAX_TEXT = 5 * 1024 * 1024;

/** The JSON object that starts at `from`, or null. */
function objectAt(text, from) {
  let depth = 0;
  let quoted = false;
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === "\\") i++;
      else if (c === '"') quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) {
      try { return JSON.parse(text.slice(from, i + 1)); } catch { return null; }
    }
  }
  return null;
}

/** A gtm.js script's own data with only the parts fromPublished() reads, or null when it holds none. */
export function readPublished(script) {
  const text = String(script ?? "").slice(0, MAX_TEXT);
  const start = /\{\s*"resource"\s*:\s*\{/.exec(text);
  const data = start && objectAt(text, start.index);
  const r = data?.resource;
  if (!r || !["tags", "macros", "predicates", "rules"].every((k) => Array.isArray(r[k]))) return null;
  // The globals a custom template may use say which platform it is for: Meta's asks for fbq.
  const globals = {};
  for (const [fn, p] of Object.entries(data.permissions ?? {})) {
    if (fn.startsWith("__cvt_")) globals[fn] = (p?.access_globals?.keys ?? []).map((k) => String(k?.key ?? "")).slice(0, 20);
  }
  return {
    published: true, version: r.version ? String(r.version) : null, globals,
    tags: r.tags, predicates: r.predicates, rules: r.rules,
    macros: r.macros.map((m) => Object.fromEntries(Object.entries(m).filter(([k]) => k !== "vtp_javascript"))),
  };
}

// Tags GTM adds itself to listen for clicks, scrolls and the like, one per trigger that needs it.
const LISTENERS = new Set(["cl", "lcl", "fsl", "hl", "jel", "sdl", "evl", "tl", "ytl", "tg"]);
export const isListener = (tag) => LISTENERS.has(String(tag?.function ?? "").replace(/^__/, ""));

const GLOBALS = { fbq: "meta", _fbq: "meta", ttq: "tiktok", rdt: "reddit", _tfa: "taboola", obapi: "outbrain", amzn: "amazon_ads", amplitude: "amplitude", mixpanel: "mixpanel", ym: "yandex_metrica", hj: "hotjar", clarity: "clarity", uetq: "microsoft_ads", pintrk: "pinterest", snaptr: "snapchat", twq: "x", lintrk: "linkedin" };
const URL_NAMES = { URL: "Page URL", PATH: "Page Path", HOST: "Page Hostname" };
const EVENT_TYPES = Object.fromEntries([...Object.entries(PAGE_ACTION_EVENTS), ...Object.entries(PAGE_EVENTS)].map(([type, event]) => [event, type]));
const OPS = new Set(["_eq", "_cn", "_sw", "_ew", "_re", "_lt", "_le", "_gt", "_ge"]);

/** A published container as an export: { published, containerVersion: { tag, trigger, variable } }, named in `lang`. */
export function fromPublished(data, lang = "en") {
  const t = messages(lang).gtm.published;
  const names = [];
  const taken = new Map(); // name -> the variable that has it
  const kinds = t.variables;
  data.macros.forEach((m, i) => {
    const type = String(m.function).replace(/^__/, "");
    const plainUrl = type === "u" && !m.vtp_queryKey && !m.vtp_customUrlSource && !m.vtp_stripWww && URL_NAMES[m.vtp_component ?? "URL"];
    let name = type === "e" ? "_event" : plainUrl || (type === "v" ? String(m.vtp_name) : [kinds[type] ?? type, typeof m.vtp_name === "string" ? m.vtp_name : m.vtp_queryKey].filter(Boolean).join(" "));
    // The event and the page address are the same whichever copy is read; anything else needs a name of its own.
    const same = JSON.stringify(m);
    if (type !== "e" && !plainUrl && taken.has(name) && taken.get(name) !== same) name = `${name} #${i}`;
    taken.set(name, same);
    names.push(name);
  });
  const text = (v) => {
    if (!Array.isArray(v)) return v === undefined || v === null ? "" : String(v);
    const [kind, ...rest] = v;
    if (kind === "macro") return `{{${names[rest[0]] ?? "?"}}}`;
    if (kind === "escape") return text(rest[0]);
    if (kind === "template") return rest.map(text).join("");
    return JSON.stringify(plain(v));
  };
  const plain = (v) => {
    if (!Array.isArray(v)) return v;
    const [kind, ...rest] = v;
    if (kind === "list") return rest.map(plain);
    if (kind === "map") return Object.fromEntries(rest.flatMap((k, i) => (i % 2 ? [] : [[String(plain(k)), plain(rest[i + 1])]])));
    return text(v);
  };
  const parameters = (o) => Object.entries(o).filter(([k]) => k.startsWith("vtp_")).map(([k, v]) => ({ key: k.slice(4), value: text(v) }));

  const variable = data.macros.map((m, i) => ({
    variableId: String(i), name: names[i],
    // "Convert undefined to …" and the other format options change the value in ways not read here.
    type: Object.keys(m).some((k) => k.startsWith("convert_")) ? "converted" : String(m.function).replace(/^__/, ""),
    parameter: parameters(m),
  }));

  const isEvent = (p) => Array.isArray(p?.arg0) && p.arg0[0] === "macro" && data.macros[p.arg0[1]]?.function === "__e";
  const condition = (p, negate) => ({
    type: OPS.has(p.function) ? p.function : String(p.function).replace(/^_/, "").toUpperCase(),
    parameter: [{ key: "arg0", value: text(p.arg0) }, { key: "arg1", value: text(p.arg1) }, ...(p.ignore_case ? [{ key: "ignore_case", value: "true" }] : []), ...(negate ? [{ key: "negate", value: "true" }] : [])],
  });
  const firing = new Map();
  const blocking = new Map();
  const trigger = data.rules.map((rule, i) => {
    const part = (name) => rule.filter((x) => x[0] === name).flatMap((x) => x.slice(1));
    const conditions = [...part("if").map((n) => [data.predicates[n], false]), ...part("unless").map((n) => [data.predicates[n], true])].filter(([p]) => p);
    const events = conditions.filter(([p]) => isEvent(p));
    // The id a listener gave its trigger is not something the site's owner would recognise.
    const listenerId = ([p]) => Array.isArray(p.arg0) && names[p.arg0[1]] === "gtm.triggers";
    const others = conditions.filter((c) => !events.includes(c));
    const label = [
      ...events.map(([p, no]) => `${no ? "≠ " : ""}${text(p.arg1).replace(/^\^\(?|\)?\$$/g, "").replaceAll("|", ", ")}`),
      ...others.filter((c) => !listenerId(c)).map(([p, no]) => `${text(p.arg0).replace(/[{}]/g, "")} ${no ? "≠ " : ""}${t.ops[p.function] ?? p.function} ${text(p.arg1)}`),
    ].filter((x, n, all) => all.indexOf(x) === n).join(" + ");
    const id = `p${i}`;
    for (const n of part("add")) firing.set(n, [...(firing.get(n) ?? []), id]);
    for (const n of part("block")) blocking.set(n, [...(blocking.get(n) ?? []), id]);
    const only = events.length === 1 && !events[0][1] && events[0][0].function === "_eq" ? text(events[0][0].arg1) : null;
    const type = !events.length || only === "gtm.triggerGroup" ? "TRIGGER_GROUP" : EVENT_TYPES[only] ?? "CUSTOM_EVENT";
    return { triggerId: id, name: label.length > 90 ? `${label.slice(0, 89)}…` : label || id, type, ...(type === "CUSTOM_EVENT" ? { customEventFilter: events.map(([p, no]) => condition(p, no)) } : {}), filter: others.map(([p, no]) => condition(p, no)) };
  });

  const tag = data.tags.flatMap((raw, i) => {
    if (isListener(raw)) return [];
    const paused = raw.function === "__paused";
    const type = String(paused ? raw.vtp_originalTagType : raw.function).replace(/^__/, "");
    const p = Object.fromEntries(parameters(raw).map((x) => [x.key, x.value]));
    const platform = (data.globals[raw.function] ?? []).map((g) => GLOBALS[g.split(".")[0].toLowerCase()]).find(Boolean) ?? null;
    // In Meta's template eventName only says which of the two other fields holds the name.
    const event = (/^(standard|custom)$/.test(p.eventName ?? "") ? [p.eventName === "custom" ? p.customEventName : p.standardEventName] : [p.eventName, p.standardEventName, p.customEventName, p.event_name]).find((v) => v && !/[{[]/.test(v));
    const kind = t.tags[type] ?? (type === "html" ? t.html : type.startsWith("cvt_") ? t.template(platform) : type);
    const facts = type === "awct" ? [p.conversionId, p.conversionLabel].filter(Boolean).join("/") : event ?? (type === "googtag" ? p.tagId : null);
    const id = String(raw.tag_id ?? i);
    const consent = Array.isArray(raw.consent) ? raw.consent.slice(1).filter((x) => typeof x === "string") : [];
    return [{
      tagId: id, type, name: `${kind}${facts && !/\{\{/.test(facts) ? `: ${facts}` : ""} (#${id})`, parameter: parameters(raw), paused, ...(platform ? { platform } : {}),
      firingTriggerId: firing.get(i) ?? [], blockingTriggerId: blocking.get(i) ?? [],
      ...(consent.length ? { consentSettings: { consentStatus: "NEEDED", consentType: { list: consent.map((value) => ({ value })) } } } : {}),
    }];
  });
  return { published: true, containerVersion: { tag, trigger, variable } };
}
