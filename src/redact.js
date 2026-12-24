import { sha256 } from "./sha256.js";

// Ad platforms receive user data for matching (GA4 and Google Ads enhanced conversions,
// Meta advanced matching, TikTok context.user), and sites push it to the dataLayer for
// their tags. The audit stores and shows requests and pushes, so those values are replaced
// with a marker that keeps only their length and whether they look hashed. The plain ones
// are reported as a personal data risk.

const USER_KEYS = new Set([
  "em", "ph", "fn", "ln", "ge", "db", "ct", "st", "zp", "country", "external_id", "uid", "user_id", "_uid",
  "email", "phone", "phone_number", "first_name", "last_name", "street", "city", "region", "postal_code", "zip",
  "sha256_email_address", "sha256_phone_number", "sha256_email", "sha256_phone", "email_address", "u_hem", "u_hpn",
  // Segment and Mixpanel profiles.
  "userid", "firstname", "lastname", "$user_id", "$email", "$phone", "$first_name", "$last_name", "$name",
]);
// In dataLayer pushes, short names like "city" or "country" are often page data, so only
// these names, values under a user data object, and email-like values are redacted there.
const PUSH_KEYS = new Set(["email", "email_address", "phone", "phone_number", "sha256_email_address", "sha256_phone_number", "sha256_email", "sha256_phone"]);
const USER_OBJECTS = /(^|\.)(user_data|user_provided_data|enhanced_conversion_data)(\.|$)/;

const EMAIL = /^(mailto:)?[^\s@]+@([^\s@?]+\.[^\s@?]+)(\?.*)?$/i;

// Second levels that are shared under a country code (shop.com.tr, shop.co.uk), and hosting
// suffixes whose subdomains belong to different owners (shop.myshopify.com).
const SHARED_SECOND_LEVELS = new Set(["com", "co", "org", "net", "gov", "edu", "ac", "gen", "web", "bel", "k12", "or", "ne", "go"]);
const SHARED_SUFFIXES = ["myshopify.com", "github.io", "vercel.app", "pages.dev", "netlify.app", "herokuapp.com", "web.app", "firebaseapp.com", "appspot.com", "wixsite.com", "blogspot.com", "azurewebsites.net", "cloudfront.net", "workers.dev"];

/** "www.shop.example.com.tr" -> "example.com.tr", "a.shop.myshopify.com" -> "shop.myshopify.com": the part one owner controls. */
export function siteOf(host) {
  const labels = String(host).toLowerCase().replace(/\.$/, "").split(".");
  const name = labels.join(".");
  const shared = SHARED_SUFFIXES.find((s) => name === s || name.endsWith(`.${s}`));
  let n = 2;
  if (shared) n = shared.split(".").length + 1;
  else if (labels.length >= 3 && labels.at(-1).length === 2 && SHARED_SECOND_LEVELS.has(labels.at(-2))) n = 3;
  return labels.slice(-n).join(".");
}

/** Whether an email address is on the audited site's own domain, like hello@shop.com on a link at shop.com. */
export function isOwnAddress(email, siteHost) {
  if (!siteHost) return false;
  const domain = String(email).trim().match(EMAIL)?.[2];
  return Boolean(domain) && siteOf(domain) === siteOf(siteHost);
}

// Fields that hold a link or its text. The site's own address there is a contact link it shows.
const LINK_KEYS = new Set(["link_url", "link_text", "click_url", "click_text"]);
const isLinkKey = (key) => {
  const k = String(key ?? "").toLowerCase();
  return LINK_KEYS.has(k.split(".").pop()) || /(^|\.)gtm\.element(url|text)$/.test(k);
};

/**
 * A value that is an email address (or a mailto: link to one), whatever its field is called.
 * The site's own address in a mailto: link or a link field is a contact link it shows, not
 * visitor data. Anywhere else even an own-domain address could be a visitor's (staff, B2B).
 */
const isEmail = (v, site, key) => {
  if (typeof v !== "string" || !EMAIL.test(v.trim())) return false;
  const link = /^mailto:/i.test(v.trim()) || isLinkKey(key);
  return !(link && isOwnAddress(v, site));
};

/** Whether a request parameter (or dotted JSON path) carries user data for ad matching. */
export function isUserDataKey(key) {
  const k = String(key).toLowerCase();
  if (/^ud(ff)?\[.+\]$/.test(k)) return true; // Meta advanced matching: ud[em], and udff[em] in newer pixels
  if (/^(ep|epn|up|upn)\.(user_data|email|phone|user_id)/.test(k)) return true;
  if (/^context\.user\.(email|phone|phone_number|external_id)$/.test(k)) return true;
  if (USER_OBJECTS.test(k)) return true;
  return USER_KEYS.has(k.split(".").pop());
}

/** Whether a dataLayer push field carries user data: see PUSH_KEYS. */
const isPushUserKey = (path) => USER_OBJECTS.test(path.toLowerCase()) || PUSH_KEYS.has(path.toLowerCase().split(".").pop());

/** "tv.1~em.<hash>" and plain hex or base64 digests count as hashed; anything with @ or spaces doesn't. */
export function looksHashed(value) {
  const v = String(value);
  if (/[@\s]/.test(v)) return false;
  return v.split("~").every((p) => p === "" || /^tv\.\d+$/.test(p) || /^[A-Za-z0-9+/=_-]{32,}$/.test(p.replace(/^[a-z0-9]{1,4}\./i, "")));
}

const marker = (value) => `[redacted: ${String(value).length} chars, ${looksHashed(value) ? "looks hashed" : "plain"}]`;
const emptyFound = () => ({ fields: [], plain: [] });

// The site's own user ID (GA4 uid / user_id): a pseudonymous ID that GA4 expects as it is, not hashed. It is still
// masked, but counts as plain personal data only when it is an email address or a phone number.
const ID_KEY = /(^|\.)(uid|\$?user_id|userid|_uid)$/i;
const PHONE = /^(\+\d{7,15}|0\d{9,10})$/;
const isContactValue = (v) => EMAIL.test(String(v).trim()) || PHONE.test(String(v).replace(/[\s()-]/g, ""));

// A GA4 event parameter with one of these names is nearly always the page's own data (the shop's country, a store's
// city). It is still redacted, since it could be a visitor's, but it is not reported as user data sent in plain text.
const PAGE_GEO = /^epn?\.(country|city|region|zip|postal_code|st|ct|zp)$/i;

// What a tag sends when the field it reads is empty: these words, or the SHA-256 of one or of nothing. They are no
// one's data and match no one. Google writes the digest in base64url, the others in hex.
const NOTHING = ["undefined", "null", "none", "nan", "false", "[object object]"];
const NOTHING_HASHED = new Set(["", ...NOTHING].map(sha256).flatMap((bytes) => [
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(""),
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""),
]));

/** The fields in a user data value that hold nothing: the key itself, or the parts of Google's "tv.1~em.<hash>~ph.<hash>". */
function emptyFields(key, value) {
  const v = String(value).trim();
  if (NOTHING.includes(v.toLowerCase())) return [key];
  return v.split("~").flatMap((part) => {
    const [, name, digest] = /^(?:([a-z]{1,4}\d?)\.)?(.+)$/i.exec(part) ?? [];
    if (!digest) return [];
    const same = NOTHING_HASHED.has(/^[0-9a-f]{64}$/i.test(digest) ? digest.toLowerCase() : digest.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""));
    return same ? [name ?? key] : [];
  });
}

// Contact fields the ad platforms match on by SHA-256 alone. An MD5 (32 hex digits) or SHA-1 (40) there matches no one.
const MATCH_KEY = /(^|[.[])(em|ph|fn|ln|email|email_address|phone|phone_number|sha256_email(_address)?|sha256_phone(_number)?)\]?$/i;
const OTHER_HASH = /^([0-9a-f]{32}|[0-9a-f]{40})$/i;

/** Collects what was redacted: { fields: keys, plain: keys whose value was not hashed, empty: fields that held nothing, misHashed: contact fields with another hash than SHA-256 }. */
function note(found, key, value) {
  found.fields.push(key);
  const empty = emptyFields(key, value);
  if (empty.length) (found.empty ??= []).push(...empty);
  if (MATCH_KEY.test(key) && OTHER_HASH.test(String(value).trim())) (found.misHashed ??= []).push(key);
  if (!NOTHING.includes(String(value).trim().toLowerCase()) && !looksHashed(value) && !PAGE_GEO.test(key) && (!ID_KEY.test(String(key)) || isContactValue(value))) found.plain.push(key);
  return marker(value);
}

// Criteo OneTag nests each event as a query string in p0, p1, …; its setEmail entry (e=ce) carries the email hash in m.
const isNestedEvent = (k, v) => /^p\d+$/.test(k) && /^e=/.test(v);
const nestedUserKey = (k) => /^m(\[\d*\])?$/.test(k) || isUserDataKey(k);

/**
 * JSON inside a parameter, such as Pinterest's pd={"em": "<hash>"}, holds user data under its own keys and can be cut
 * at the size limit. Unchanged when it holds none.
 */
function redactUserJson(text, name, found, site) {
  let data;
  try { data = JSON.parse(text); } catch { return redactBody(text, found).text; }
  const before = found.fields.length;
  const out = JSON.stringify(redactJson(data, name, found, isUserDataKey, site));
  return found.fields.length > before ? out : text;
}

/** Base64 JSON as text, or null: how older Mixpanel tags send data=. */
export function base64Json(value) {
  if (!/^[A-Za-z0-9+/_-]{8,}={0,2}$/.test(value)) return null;
  try {
    const bytes = Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return /^\s*[{[]/.test(text) ? text : null;
  } catch {
    return null;
  }
}

/** Redacts form-encoded parameters (a URL query or a GA4 body line). Returns null when nothing needed it. */
function redactParamString(text, found, site) {
  const params = new URLSearchParams(text);
  let changed = false;
  const out = new URLSearchParams();
  for (const [k, v] of params) {
    if (k === "browser-info" && /(^|:)uid:[^:]/.test(v)) {
      // Yandex Metrica packs its fields as key:value pairs in one parameter; uid is the site's own user ID.
      changed = true;
      out.append(k, v.replace(/(^|:)uid:([^:]+)/g, (_, start, id) => `${start}uid:${note(found, "uid", id)}`));
    } else if (isNestedEvent(k, v)) {
      const inner = new URLSearchParams();
      for (const [ik, iv] of new URLSearchParams(v)) {
        const hide = nestedUserKey(ik) || isEmail(iv, site, ik);
        if (hide) changed = true;
        inner.append(ik, hide ? note(found, ik, iv) : iv);
      }
      out.append(k, inner.toString());
    } else if (k === "data" && base64Json(v)) {
      const plain = base64Json(v);
      const text = redactUserJson(plain, k, found, site);
      if (text !== plain) changed = true;
      out.append(k, text === plain ? v : text);
    } else if (!isUserDataKey(k) && /^\s*[{[]/.test(v)) {
      const text = redactUserJson(v, k, found, site);
      if (text !== v) changed = true;
      out.append(k, text);
    } else if (isUserDataKey(k) || isEmail(v, site, k)) {
      changed = true;
      out.append(k, note(found, k, v));
    } else out.append(k, v);
  }
  return changed ? out.toString() : null;
}

/** Redacts user data in a URL's query. Returns the URL unchanged when there is none. site: see isOwnAddress. */
export function redactUrl(url, found = emptyFound(), site = null) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return { url, ...found };
  }
  const query = redactParamString(u.search, found, site);
  if (query === null) return { url, ...found };
  u.search = query;
  return { url: u.href, ...found };
}

function redactJson(value, path, found, isKey, site = null) {
  if (Array.isArray(value)) return value.map((v) => redactJson(v, path, found, isKey, site));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redactJson(v, path ? `${path}.${k}` : k, found, isKey, site)]));
  }
  if ((typeof value === "string" || typeof value === "number") && ((path && isKey(path)) || isEmail(value, site, path))) return note(found, path || "(value)", value);
  return value;
}

// "key": "value" and "key": 123 pairs, for JSON cut at the size limit.
const PAIR = /"([^"\\]{1,64})"(\s*:\s*)("(?:[^"\\]|\\.)*"|-?\d[\d.eE+-]*)/g;
// An email address as a string anywhere in the text, such as an item of an array.
const EMAIL_LITERAL = /"([^"\\\s@]+@[^"\\\s@]+\.[^"\\\s@]+)"/g;
// The start of an object that holds only user data, whatever its keys are called.
const USER_OBJECT_START = /"(user_data|user_provided_data|enhanced_conversion_data)"\s*:\s*\{/g;

/** Where the object that opens at `from` (the index of its brace) ends, or the text's end when the cut took its close. */
function objectEnd(text, from) {
  let depth = 0;
  let inString = false;
  for (let i = from; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (ch === "\\") i++;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) return i + 1;
  }
  return text.length;
}

/** JSON that no longer parses because it was cut at the size limit: every value under a user data object is redacted, as in whole JSON. */
function redactUserObjects(text, found) {
  let out = "";
  let at = 0;
  for (const m of text.matchAll(USER_OBJECT_START)) {
    if (m.index < at) continue; // inside an object already handled
    const open = m.index + m[0].length - 1;
    const end = objectEnd(text, open);
    out += text.slice(at, open) + text.slice(open, end).replace(PAIR, (all, k, sep, raw) => `"${k}"${sep}"${note(found, `${m[1]}.${k}`, raw.startsWith('"') ? raw.slice(1, -1) : raw)}"`);
    at = end;
  }
  return out + text.slice(at);
}

// A string value the cut left open at the very end.
const OPEN_VALUE = /("(?:[^"\\]{1,64})"\s*:\s*)"(?:[^"\\]|\\.)*$/;

/**
 * A multipart form body (what sendBeacon sends for a FormData, as Meta's pixel does) as form-encoded text, so one
 * reader and one redaction cover both; files are left out. Any other body comes back unchanged.
 */
export function formText(body) {
  const text = String(body ?? "");
  const boundary = /^(--\S+)\r?\nContent-Disposition:\s*form-data/i.exec(text)?.[1];
  if (!boundary) return text;
  const params = new URLSearchParams();
  for (const part of `\n${text}`.split(`\n${boundary}`).slice(1)) {
    const m = /^\r?\n([\s\S]*?)\r?\n\r?\n([\s\S]*)$/.exec(part);
    const name = m && /;\s*name="([^"]*)"/i.exec(m[1])?.[1];
    if (name && !/;\s*filename=/i.test(m[1])) params.append(name, m[2].replace(/\r$/, ""));
  }
  return params.toString();
}

/** Redacts user data in a POST body: JSON (TikTok), form-encoded lines (GA4 batches) or a multipart form (Meta). */
export function redactBody(body, found = emptyFound()) {
  const text = formText(body);
  const trimmed = text.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      return { text: JSON.stringify(redactJson(JSON.parse(trimmed), "", found, isUserDataKey)), ...found };
    } catch {
      // Cut at the size limit: redact pairs by name or email-like value, and drop a value left open at the end.
      const redacted = redactUserObjects(text, found)
        .replace(PAIR, (all, k, sep, raw) => {
          const v = raw.startsWith('"') ? raw.slice(1, -1) : raw;
          if (v.startsWith("[redacted: ")) return all; // already done, under a user data object
          return isUserDataKey(k) || isEmail(v) ? `"${k}"${sep}"${note(found, k, v)}"` : all;
        })
        .replace(EMAIL_LITERAL, (all, v) => (isEmail(v) ? `"${note(found, "(value)", v)}"` : all))
        .replace(OPEN_VALUE, '$1"[cut]');
      return { text: redacted, ...found };
    }
  }
  if (/^[^\s{]*=/.test(trimmed)) {
    // Split with the line breaks kept (gtag.js uses \r\n), so a \r never becomes part of a line's last value.
    const parts = text.split(/(\r?\n)/).map((part, i) => (i % 2 ? part : redactParamString(part, found) ?? part));
    return { text: parts.join(""), ...found };
  }
  return { text, ...found };
}

/** Redacts user-data entries in parsed hit parameters. site: see isOwnAddress. */
export function redactParams(params, found = emptyFound(), site = null) {
  const out = {};
  for (const [k, v] of Object.entries(params ?? {})) out[k] = isUserDataKey(k) || isEmail(v, site, k) ? note(found, k, v) : v;
  return out;
}

/**
 * Redacts user data in a dataLayer push (GTM objects or gtag.js arguments):
 * email and phone fields, anything under user_data, and email-like values not on the site's own domain.
 */
export function redactPush(value, found = emptyFound(), site = null) {
  // gtag("set", "user_data", {...}) has no user_data key: the objects after the name are the user data.
  if (Array.isArray(value) && value.includes("user_data")) {
    return { value: value.map((v) => (v && typeof v === "object" ? redactJson(v, "user_data", found, isPushUserKey) : v)), ...found };
  }
  return { value: redactJson(value, "", found, isPushUserKey, site), ...found };
}
