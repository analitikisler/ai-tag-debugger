// The service worker: sees the recorded tab's tracking requests (webRequest), its page loads and route changes
// (webNavigation) and its cookies, takes the page hook's events from bridge.js, and writes each one to IndexedDB as
// it arrives. Chrome stops an idle worker after about 30 seconds, so nothing that matters lives only in memory:
// which tabs are recording is in chrome.storage.session, the events are in IndexedDB.
import { providerOf } from "./core/parsers.js";
import { identityOf } from "./core/identity.js";
import { siteOf } from "./core/redact.js";
import { messages } from "./core/i18n.js";
import { containersInPage, googleConsentStateInPage, pageProblemInPage } from "./core/page-hook.js";
import { detectCmpInPage } from "./core/cmp.js";
import { tcfInPage } from "./core/tcf.js";
import { bodyText } from "./lib/body.js";
import { addEvents, deleteRecording, prune, putRecording, getRecording } from "./lib/store.js";
import { POLL_LIMIT, isTraceList, matchTrace, mayMatch, serverOrigin, slimTrace } from "./lib/server.js";
import { NOT_FAILED } from "./lib/failures.js";
import { blockRules, debugRule, gpcRule, isDebugRewrite, isLocalAnswer, rulesFor } from "./lib/testmode.js";
import { addMessages, freshen, parseMemo, previewLink, previewQuery, sessionOf, traceOf } from "./lib/sgtm.js";


// Settings hold keys the person entered (a server's token, an AI service's key): only the extension's own pages read them,
// never the scripts it puts into a website.
chrome.storage.local.setAccessLevel?.({ accessLevel: "TRUSTED_CONTEXTS" }).catch(() => {});

chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
});

// ---------- which tabs are recording ----------

/**
 * { [tabId]: { rec, origin, host } }, kept in session storage so a restarted worker still knows, and in memory so the
 * request listener, which sees every request of every tab, doesn't read storage each time.
 */
let activeCache = null;
async function active() {
  activeCache ??= (await chrome.storage.session.get("active")).active ?? {};
  return { ...activeCache };
}
async function setActive(map) {
  activeCache = { ...map };
  await chrome.storage.session.set({ active: map });
  await syncScripts(map);
}
/** The reloaded page committed: from now on its requests and pushes are recorded. */
async function arm(tabId) {
  const map = await active();
  if (!map[tabId]) return;
  map[tabId] = { ...map[tabId], armed: true };
  activeCache = { ...map };
  await chrome.storage.session.set({ active: map });
}

async function recordingFor(tabId) {
  if (tabId === undefined || tabId < 0) return null;
  return (await active())[tabId] ?? null;
}
async function language() {
  return (await chrome.storage.local.get("lang")).lang ?? (chrome.i18n.getUILanguage().toLowerCase().startsWith("tr") ? "tr" : "en");
}

/** The page hook and its bridge run on the recorded sites only, in every frame, before the site's own scripts. */
async function syncScripts(map) {
  const origins = [...new Set(Object.values(map).map((a) => a.origin))];
  // All of them: naming one that is not registered fails the whole call.
  await chrome.scripting.unregisterContentScripts().catch(() => {});
  if (!origins.length) return;
  const matches = origins.map((o) => `${o}/*`);
  const gpc = [...new Set(Object.values(map).filter((a) => a.gpc).map((a) => `${a.origin}/*`))];
  await chrome.scripting.registerContentScripts([
    { id: "aitd-bridge", matches, js: ["bridge.js"], runAt: "document_start", allFrames: true, world: "ISOLATED", persistAcrossSessions: false },
    { id: "aitd-hook", matches, js: ["core/page-hook-main.js"], runAt: "document_start", allFrames: true, world: "MAIN", persistAcrossSessions: false },
    ...(gpc.length ? [{ id: "aitd-gpc", matches: gpc, js: ["gpc.js"], runAt: "document_start", allFrames: true, world: "MAIN", persistAcrossSessions: false }] : []),
  ]);
}

// ---------- events ----------

let seq = 0;
const counts = new Map(); // rec -> { hits, pushes, steps }

async function record(rec, event, tabId) {
  const e = { t: Date.now(), ...event, seq: ++seq };
  await addEvents(rec, [e]);
  const c = counts.get(rec) ?? { requests: 0, pushes: 0, steps: 0 };
  if (event.kind === "request") c.requests += 1;
  if (event.kind === "push") c.pushes += 1;
  if (event.kind === "step") c.steps += 1;
  counts.set(rec, c);
  if (event.kind === "request" && tabId !== undefined) chrome.action.setBadgeText({ tabId, text: String(Math.min(c.requests, 999)) }).catch(() => {});
  // The panel shows hits as they land; it may be closed, which is fine.
  chrome.runtime.sendMessage({ type: "recorded", rec, event: e }).catch(() => {});
}

async function hashOf(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return btoa(String.fromCharCode(...new Uint8Array(digest))).slice(0, 16);
}

/**
 * The site's cookies by name and domain, with a short hash of each value so a change shows but the value stays out.
 * HttpOnly and the expiry come along: a server container's cookies (FPID) are HttpOnly, which is how the panel tells
 * them from the ones a tag wrote in the page.
 */
async function snapshotCookies(rec, tabId, url) {
  let host;
  try { host = new URL(url).hostname; } catch { return; }
  const cookies = await chrome.cookies.getAll({ domain: siteOf(host) }).catch(() => []);
  const out = [];
  for (const c of cookies) {
    // Tag Manager's preview cookies belong to the debugging session (this extension's or Tag Assistant's), not to
    // the site's tracking, so they are left out of what the recording says the site set.
    if (/^gtm_(auth|debug|preview)$/.test(c.name)) continue;
    out.push({ name: c.name, domain: c.domain, hash: await hashOf(c.value), httpOnly: c.httpOnly, secure: c.secure, ...(c.expirationDate ? { expirationDate: Math.round(c.expirationDate) } : {}) });
  }
  // The GA4 client ID, which every GA4 hit carries as well: a change during the visit splits it into two users.
  const id = identityOf(cookies)?.ga_client_id;
  await record(rec, { kind: "cookies", cookies: out, ...(id ? { identity: { ga_client_id: id } } : {}) }, tabId);
}

/**
 * What the CLI reads after every step (AuditSession.observe): the containers Google's registry holds (the ones that
 * ran), the preload hints, the Google tag's consent state and whether the page is a bot challenge or crashed. Read
 * in the page itself, top frame only, with the same functions the CLI uses.
 */
async function readPage(rec, tabId) {
  const run = (func) => chrome.scripting.executeScript({ target: { tabId, frameIds: [0] }, world: "MAIN", func })
    .then(([r]) => r?.result ?? null, () => null);
  const [found, tagConsent, problem, title, cmp, tcf, gpc] = await Promise.all([run(containersInPage), run(googleConsentStateInPage), run(pageProblemInPage), run(() => document.title), run(detectCmpInPage), run(tcfInPage), run(() => navigator.globalPrivacyControl === true)]);
  if (!found && !tagConsent && !problem && !tcf && !gpc) return;
  // Only the consent platform's name is kept: the panel says "Efilli banner detected", nothing more.
  await record(rec, { kind: "page", registry: found?.registry ?? [], preloads: found?.preloads ?? [], tagConsent, problem, title: String(title ?? "").slice(0, 200), ...(cmp?.vendor ? { cmp: { vendor: String(cmp.vendor).slice(0, 60) } } : {}), ...(tcf ? { tcf } : {}), ...(gpc ? { gpc } : {}) }, tabId);
}

/** Reads the page now and again a little later: GTM often registers after the load event. */
function readPageSoon(rec, tabId) {
  readPage(rec, tabId).catch(() => {});
  setTimeout(() => readPage(rec, tabId).catch(() => {}), 2500);
}

const pathOf = (url) => {
  try { const u = new URL(url); return u.pathname + (u.search ? "?…" : ""); } catch { return url; }
};

// ---------- network ----------

const recorded = new Set(); // request ids recorded, so their status is too
const rewritten = new Set(); // request ids of hits debugRule sent on with its marks, which Chrome reports a second time

// ---------- the page being left ----------
//
// A recording that starts with a reload must not take in the old page's goodbye hits (gtag's user_engagement on
// pagehide). Chrome can send them after the new page commits and even after its first script ran, with the new
// page's document id, so neither time nor id tells them apart. So before the reload, the old page is told to name
// every request it sends from then on; the worker drops requests it named. The site's requests go out unchanged.

const leaving = new Map(); // tabId -> { urls: Set<string>, until }
const LEAVING_WAIT_MS = 300; // how long a request waits for the old page's word, in the window after the reload

/** Runs in the old page (MAIN world): wraps the ways a tag sends a hit, each calling the original as it was. */
function nameOutgoingInPage() {
  if (window.__aitdLeaving) return;
  window.__aitdLeaving = true;
  const tell = (u) => {
    try { window.dispatchEvent(new CustomEvent("__aitd_leaving", { detail: new URL(String(u), location.href).href })); } catch { /* not a URL */ }
  };
  const beacon = navigator.sendBeacon?.bind(navigator);
  if (beacon) navigator.sendBeacon = function (url, data) { tell(url); return beacon(url, data); };
  const fetch0 = window.fetch;
  if (fetch0) window.fetch = function (input) { tell(input instanceof Request ? input.url : input); return fetch0.apply(this, arguments); };
  const open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) { tell(url); return open.apply(this, arguments); };
  const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src");
  if (src?.set) Object.defineProperty(HTMLImageElement.prototype, "src", { ...src, set(v) { tell(v); src.set.call(this, v); } });
}

/** Runs in the old page (isolated world): passes what the MAIN-world wrapper named on to the worker. */
function relayLeavingInPage() {
  if (window.__aitdLeavingRelay) return;
  window.__aitdLeavingRelay = true;
  window.addEventListener("__aitd_leaving", (e) => {
    if (typeof e.detail === "string" && e.detail.length < 8192) chrome.runtime.sendMessage({ type: "leaving", url: e.detail }).catch(() => {});
  });
}

async function markLeaving(tabId) {
  leaving.set(tabId, { urls: new Set(), until: Date.now() + 15_000 });
  const target = { tabId, allFrames: true };
  await chrome.scripting.executeScript({ target, world: "ISOLATED", func: relayLeavingInPage }).catch(() => {});
  await chrome.scripting.executeScript({ target, world: "MAIN", func: nameOutgoingInPage }).catch(() => {});
}

/** Whether a request is the old page's: in the window after the reload it waits a moment for the page's word. */
async function fromLeavingPage(tabId, url) {
  const l = leaving.get(tabId);
  if (!l) return false;
  if (Date.now() > l.until) { leaving.delete(tabId); return false; }
  if (!l.urls.has(url)) await new Promise((resolve) => setTimeout(resolve, LEAVING_WAIT_MS));
  if (!l.urls.has(url)) return false;
  l.urls.delete(url);
  return true;
}

chrome.webRequest.onBeforeRequest.addListener(
  (details) => {
    // The hit was recorded as the site sent it, before the marks went on.
    if (rewritten.delete(details.requestId)) return;
    // Returning nothing keeps the request untouched; the work happens after.
    (async () => {
      const a = await recordingFor(details.tabId);
      // Until the reloaded page commits, requests are the old page's goodbye (its user_engagement, sent under its
      // consent), not part of the visit being recorded.
      if (a?.armed === false) return;
      // A server container's or the tag gateway's /_/set_cookie call is kept too: it is how first-party cookies get set.
      if (!a || (!providerOf(details.url) && !/\/_\/set_cookie\/?(\?|$)/.test(details.url))) return;
      const t = Date.now();
      // Marked first: the response can come back while the request waits, and its status must not be lost.
      recorded.add(details.requestId);
      if (await fromLeavingPage(details.tabId, details.url)) { recorded.delete(details.requestId); return; }
      const body = details.method === "POST" ? await bodyText(details.requestBody) : null;
      await record(a.rec, {
        t, kind: "request", requestId: details.requestId, url: details.url, method: details.method,
        type: details.type === "xmlhttprequest" ? "xhr" : details.type === "main_frame" || details.type === "sub_frame" ? "document" : details.type,
        frameId: details.frameId, initiator: details.initiator ?? null, ...(body !== null ? { body } : {}),
      }, details.tabId);
      if (a.server && details.url.startsWith(`${a.server}/`)) await expectTrace(a.rec, details);
    })().catch(() => {});
  },
  { urls: ["http://*/*", "https://*/*"] },
  ["requestBody"],
);

// The page's own HTTP status, for the step header (a 404 or 500 page explains a step that sent nothing).
chrome.webRequest.onCompleted.addListener((d) => {
  if (d.type !== "main_frame") return;
  recordingFor(d.tabId).then((a) => a && record(a.rec, { kind: "doc", url: d.url, status: d.statusCode }, d.tabId)).catch(() => {});
}, { urls: ["http://*/*", "https://*/*"], types: ["main_frame"] });

// A server container that names itself (the ai tagging server's x-tagging-server header): the name only.
const softwareOf = (headers) => {
  const v = headers?.find((h) => h.name.toLowerCase() === "x-tagging-server")?.value ?? "";
  return /^[\w.-]{1,40}$/.test(v) ? v : null;
};
const onDone = (details, status, { software = null, error = null, local = false } = {}) => {
  if (!recorded.has(details.requestId)) return;
  recorded.delete(details.requestId);
  recordingFor(details.tabId).then((a) => a && record(a.rec, { kind: "status", requestId: details.requestId, status, ...(software ? { software } : {}), ...(error ? { error } : {}), ...(local ? { local } : {}) })).catch(() => {});
};
chrome.webRequest.onCompleted.addListener((d) => onDone(d, d.statusCode, { software: softwareOf(d.responseHeaders) }), { urls: ["http://*/*", "https://*/*"] }, ["responseHeaders"]);
// Test mode's own answer. Chrome then reports the redirected request as aborted, which must not replace this.
chrome.webRequest.onBeforeRedirect.addListener((d) => {
  if (isLocalAnswer(d.redirectUrl)) onDone(d, 204, { local: true });
  else if (isDebugRewrite(d.url, d.redirectUrl)) rewritten.add(d.requestId);
}, { urls: ["http://*/*", "https://*/*"] });
// Any other error keeps its name: it tells an ad blocker (ERR_BLOCKED_BY_CLIENT) from a network failure.
chrome.webRequest.onErrorOccurred.addListener((d) => (NOT_FAILED.test(d.error) ? onDone(d, "aborted") : onDone(d, "failed", { error: d.error })), { urls: ["http://*/*", "https://*/*"] });

// ---------- navigation ----------

chrome.webNavigation.onCommitted.addListener(async (d) => {
  if (d.frameId !== 0) return;
  const a = await recordingFor(d.tabId);
  if (!a) return;
  if (a.armed === false) {
    await arm(d.tabId);
    // The old page's pagehide runs around the commit; a few seconds is plenty.
    const l = leaving.get(d.tabId);
    if (l) l.until = Math.min(l.until, Date.now() + 3000);
  }
  const m = messages(await language()).extension;
  await record(a.rec, { kind: "step", action: "navigate", url: d.url, label: m.stepOpened(pathOf(d.url)) }, d.tabId);
});

// A single-page app changes its route without a page load; each route is its own step, as Analytics Debugger shows it.
chrome.webNavigation.onHistoryStateUpdated.addListener(async (d) => {
  if (d.frameId !== 0) return;
  const a = await recordingFor(d.tabId);
  if (!a) return;
  const m = messages(await language()).extension;
  await record(a.rec, { kind: "step", action: "route", url: d.url, label: m.stepRoute(pathOf(d.url)) }, d.tabId);
  setTimeout(() => readPage(a.rec, d.tabId).catch(() => {}), 1500);
});

chrome.webNavigation.onCompleted.addListener(async (d) => {
  if (d.frameId !== 0) return;
  const a = await recordingFor(d.tabId);
  if (!a) return;
  await snapshotCookies(a.rec, d.tabId, d.url);
  readPageSoon(a.rec, d.tabId);
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const a = await recordingFor(tabId);
  if (a) await stop(tabId);
});

// ---------- the panel and the page hook ----------

/** Clears a site's cookies and storage, so a recording starts as a first-time visitor and the consent banner shows. */
async function clearSite(origin) {
  await chrome.browsingData.remove({ origins: [origin] }, { cookies: true, localStorage: true, cacheStorage: true, indexedDB: true, serviceWorkers: true }).catch(() => {});
}

// ---------- the ai tagging server ----------

/** The server connected for a site, { url, token }, kept on this computer only. */
async function serverFor(host) {
  const { servers = {} } = await chrome.storage.local.get("servers");
  return servers[host] ?? null;
}

/** GET on the server's admin API with its token. The token goes to that server only, never anywhere else. */
async function adminGet(srv, path) {
  const res = await fetch(`${srv.url}${path}`, { headers: { authorization: `Bearer ${srv.token}` }, credentials: "omit", cache: "no-store" });
  if (!res.ok) throw Object.assign(new Error(String(res.status)), { status: res.status });
  return res.json();
}

/**
 * Opens Google's server-side GTM preview for this browser: /gtm/debug starts a session, and its three cookies on the
 * server's domain put the hits this browser sends there into preview. The cookies are set here as well, so they are
 * in place whatever the browser does with a response to the extension, and renewed before each poll (they last 5
 * minutes). The session id, or null when the address is no server container with that ID.
 */
async function openPreview(p) {
  const res = await fetch(`${p.url}/gtm/debug?${previewQuery(p)}`, { credentials: "include", cache: "no-store" });
  if (!res.ok) return null;
  const session = sessionOf(await res.text());
  if (session) await setPreviewCookies(p, session);
  return session;
}
async function setPreviewCookies(p, session) {
  const u = new URL(p.url);
  const secure = u.protocol === "https:";
  const expirationDate = Math.floor(Date.now() / 1000) + 300;
  for (const [name, value] of [["gtm_auth", p.auth], ["gtm_debug", session], ["gtm_preview", p.env]]) {
    await chrome.cookies.set({ url: `${u.origin}/`, name, value: `${p.id}=${value}`, path: "/", secure, httpOnly: true, sameSite: secure ? "no_restriction" : "lax", expirationDate }).catch(() => {});
  }
}
async function closePreview(url) {
  const origin = new URL(url).origin;
  for (const name of ["gtm_auth", "gtm_debug", "gtm_preview"]) await chrome.cookies.remove({ url: `${origin}/`, name }).catch(() => {});
}

/** Whether these details reach an ai tagging server: the latest trace id, or why not ("401", "404", "network"). */
async function testServer(url, token) {
  // A server-side GTM preview link instead of an address: the container must answer with a preview session.
  const preview = previewLink(url);
  if (preview) {
    try {
      const session = await openPreview(preview);
      if (session) await closePreview(preview.url);
      return session ? { ok: true, url: preview.url, kind: "sgtm", preview } : { ok: false, error: "preview" };
    } catch {
      return { ok: false, error: "network" };
    }
  }
  const origin = serverOrigin(url);
  if (!origin) return { ok: false, error: "url" };
  try {
    const json = await adminGet({ url: origin, token }, "/admin/api/traces?limit=1");
    return isTraceList(json) ? { ok: true, url: origin, latest: json.latest } : { ok: false, error: "not" };
  } catch (err) {
    return { ok: false, error: err.status ? String(err.status) : "network" };
  }
}

const traceKey = (rec) => `srv:${rec}`;
const polls = new Map(); // rec -> timer
// Requests arrive in bursts while a poll runs; one at a time, so neither overwrites the other's pending list.
let serverQueue = Promise.resolve();
const serially = (fn) => (...args) => (serverQueue = serverQueue.then(() => fn(...args)).catch(() => {}));

/** A request to the server this recording sent: its trace is fetched on the next poll. */
const expectTrace = serially(async (rec, details) => {
  const key = traceKey(rec);
  const s = (await chrome.storage.session.get(key))[key];
  if (!s) return;
  const u = new URL(details.url);
  s.pending = [...s.pending.slice(-199), { requestId: details.requestId, path: u.pathname, query: u.search.slice(1), t: Date.now() }];
  if (s.kind === "sgtm") {
    // The preview stream may already hold this request's messages.
    await matchGroups(rec, s, Object.keys(s.groups));
    await chrome.storage.session.set({ [key]: s });
    memoLoop(rec);
    return;
  }
  await chrome.storage.session.set({ [key]: s });
  schedulePoll(rec, 1500);
});

// ---------- server-side GTM's preview link, picked up from Tag Manager ----------
//
// Preview in a server container makes Tag Manager open a tab on the server itself: <server>/gtm/debug?id=GTM-…&
// gtm_auth=…&gtm_preview=env-…, the very link the extension needs. It is noted when such a tab opens (and found in
// tabs already open when the panel asks), a container already connected takes a newer link by itself, and the panel
// offers to connect one that belongs to the site.

async function notePreview(url) {
  const p = previewLink(url);
  if (!p) return;
  const { previews = [] } = await chrome.storage.session.get("previews");
  // Known already, with the same link: nothing to note or announce (the panel asks for the list on every visit).
  if (previews.some((x) => x.id === p.id && x.url === p.url && x.auth === p.auth && x.env === p.env)) return;
  const list = [{ ...p, at: Date.now() }, ...previews.filter((x) => !(x.id === p.id && x.url === p.url))].slice(0, 10);
  await chrome.storage.session.set({ previews: list });
  const { servers = {} } = await chrome.storage.local.get("servers");
  const fresh = freshen(servers, p);
  if (fresh) await chrome.storage.local.set({ servers: fresh });
  chrome.runtime.sendMessage({ type: "previewFound", preview: { ...p, at: Date.now() }, refreshed: Boolean(fresh) }).catch(() => {});
}
chrome.webNavigation.onCommitted.addListener((d) => { if (d.frameId === 0) notePreview(d.url).catch(() => {}); }, { url: [{ pathSuffix: "/gtm/debug", queryContains: "gtm_auth=" }] });

/** The previews noted so far, with any preview tab still open added. */
async function previewsFound() {
  const tabs = await chrome.tabs.query({}).catch(() => []);
  for (const t of tabs) if (t.url && previewLink(t.url)) await notePreview(t.url);
  return (await chrome.storage.session.get("previews")).previews ?? [];
}

// ---------- server-side GTM's preview stream ----------

const memoLoops = new Set(); // recordings whose preview stream is being read

/** Gives each request group of the preview stream to the hit it belongs to, and records what is known of it. */
async function matchGroups(rec, s, gids) {
  for (const gid of gids) {
    const g = s.groups[gid];
    if (!g?.url) continue;
    if (!g.requestId) {
      const path = g.url;
      const ga = (q) => { const p = new URLSearchParams(q); return p.get("cid") && p.get("_p") && p.get("_s") ? `${p.get("cid")}|${p.get("_p")}|${p.get("_s")}` : null; };
      const key = ga(path.split("?")[1] ?? "");
      const hit = s.pending.find((p) => `${p.path}${p.query ? `?${p.query}` : ""}` === path) ?? (key ? s.pending.find((p) => ga(p.query) === key) : null);
      if (!hit) continue;
      g.requestId = hit.requestId;
      s.pending = s.pending.filter((p) => p !== hit);
    }
    s.seen = true;
    await record(rec, { kind: "server", requestId: g.requestId, trace: traceOf(g) });
  }
  // A long recording keeps the last 200 requests' groups: older ones are complete and recorded.
  const ids = Object.keys(s.groups);
  for (const gid of ids.slice(0, Math.max(0, ids.length - 200))) delete s.groups[gid];
}

/** Reads the preview stream while the recording runs: get_memo answers when there is news, or with 204 after ~20 s. */
async function memoLoop(rec) {
  if (memoLoops.has(rec)) return;
  memoLoops.add(rec);
  try {
    for (;;) {
      const key = traceKey(rec);
      const s = (await chrome.storage.session.get(key))[key];
      if (!s || s.kind !== "sgtm" || s.closed) break;
      const srv = await serverFor(s.host);
      if (!srv?.id) break;
      await setPreviewCookies(srv, s.session);
      const stop = new AbortController();
      const timer = setTimeout(() => stop.abort(), 30_000);
      let res = null;
      try {
        res = await fetch(`${srv.url}/gtm/get_memo?${previewQuery(srv)}`, { credentials: "include", cache: "no-store", signal: stop.signal });
      } catch { /* a timeout or a network error: tried again below */ } finally { clearTimeout(timer); }
      const messages = res?.status === 200 ? parseMemo(await res.text()) : [];
      await serially(async () => {
        const now = (await chrome.storage.session.get(key))[key];
        if (!now || now.closed) return;
        const changed = addMessages(now.groups, messages);
        await matchGroups(rec, now, changed);
        // Hits sent to the container that never showed up in its preview: the preview link is out of date.
        const stale = !now.seen && now.pending.some((p) => Date.now() - p.t > 15_000);
        if (stale) await setStatus(rec, now, "error", "nodata");
        else if (res && !res.ok && res.status !== 204) await setStatus(rec, now, "error", String(res.status));
        else if (res && now.status !== "ok" && now.seen) await setStatus(rec, now, "ok");
        now.pending = now.pending.filter((p) => Date.now() - p.t < 60_000);
        await chrome.storage.session.set({ [key]: now });
      })();
      if (!res) await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  } finally {
    memoLoops.delete(rec);
  }
}

function schedulePoll(rec, ms) {
  if (polls.has(rec)) return;
  polls.set(rec, setTimeout(() => { polls.delete(rec); pollTraces(rec).catch(() => {}); }, ms));
}

/**
 * Reads the traces newer than the last one seen and keeps those of this recording's requests, matched by path and
 * query (see matchTrace). Requests still without a trace are asked about again for 30 seconds.
 */
const pollTraces = serially(async (rec) => {
  const key = traceKey(rec);
  const s = (await chrome.storage.session.get(key))[key];
  if (!s?.pending.length) return;
  const srv = await serverFor(s.host);
  if (!srv) return;
  let list;
  try {
    list = await adminGet(srv, `/admin/api/traces?after=${s.last}&limit=${POLL_LIMIT}`);
  } catch (err) {
    return setStatus(rec, s, "error", err.status ? String(err.status) : "network");
  }
  if (!isTraceList(list)) return setStatus(rec, s, "error", "not");
  // Newest first from the server; oldest first here, so a request takes the first trace that fits it.
  for (const summary of [...list.traces].reverse()) {
    if (!mayMatch(summary, s.pending)) continue;
    const detail = await adminGet(srv, `/admin/api/traces/${summary.id}`).catch(() => null);
    const hit = detail && matchTrace(detail, s.pending);
    if (!hit) continue;
    s.pending = s.pending.filter((p) => p !== hit);
    await record(rec, { kind: "server", requestId: hit.requestId, trace: slimTrace(detail) });
  }
  s.last = Math.max(s.last, list.latest);
  s.pending = s.pending.filter((p) => Date.now() - p.t < 30_000);
  if (s.status !== "ok") await setStatus(rec, s, "ok");
  await chrome.storage.session.set({ [key]: s });
  if (s.pending.length) schedulePoll(rec, 2000);
});

async function setStatus(rec, s, status, detail = null) {
  if (s.status === status && s.detail === detail) return;
  s.status = status;
  s.detail = detail;
  await chrome.storage.session.set({ [traceKey(rec)]: s });
  await record(rec, { kind: "serverStatus", url: s.url, server: s.kind ?? "aits", state: status, detail });
}

/** At the start of a recording: older traces are not this recording's, so polling starts after the latest. */
async function connectServer(rec, host) {
  const srv = await serverFor(host);
  if (!srv) return null;
  if (srv.kind === "sgtm") {
    const session = await openPreview(srv).catch(() => null);
    const s = { kind: "sgtm", host, url: srv.url, session, pending: [], groups: {}, seen: false, status: null, detail: null };
    await chrome.storage.session.set({ [traceKey(rec)]: s });
    await setStatus(rec, s, session ? "ok" : "error", session ? null : "preview");
    if (session) memoLoop(rec);
    return srv.url;
  }
  const test = await testServer(srv.url, srv.token);
  const s = { host, url: srv.url, last: test.latest ?? 0, pending: [], status: null, detail: null };
  await chrome.storage.session.set({ [traceKey(rec)]: s });
  await setStatus(rec, s, test.ok ? "ok" : "error", test.ok ? null : test.error);
  return srv.url;
}

/**
 * What happens to the tab's requests from now on, in place of what was set before; nothing by default.
 * testMode: tracking requests are answered here ("all", or "ads" for all but GA4's own). block: platforms stopped
 * altogether. debug: GA4's hits are marked for DebugView. gpc: every request says Global Privacy Control is on.
 */
async function setRules(tabId, { testMode = null, block = [], debug = false, gpc = false } = {}) {
  const rules = await chrome.declarativeNetRequest.getSessionRules();
  const removeRuleIds = rules.filter((r) => r.condition.tabIds?.includes(tabId)).map((r) => r.id);
  const first = Math.max(0, ...rules.map((r) => r.id)) + 1;
  const addRules = testMode ? rulesFor(tabId, first, { ga4: testMode === "ads" }) : [];
  addRules.push(...blockRules(tabId, first + addRules.length, block));
  if (debug && testMode !== "all" && !block.includes("ga4")) addRules.push(debugRule(tabId, first + addRules.length));
  if (gpc) addRules.push(gpcRule(tabId, first + addRules.length));
  if (removeRuleIds.length || addRules.length) await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds, addRules });
}

/** The Google consent update a banner sends, for all signals at once. Runs in the page. */
function sendConsentInPage(value) {
  const layer = (window.dataLayer ??= []);
  const gtag = typeof window.gtag === "function" ? window.gtag : function () { layer.push(arguments); };
  gtag("consent", "update", { ad_storage: value, analytics_storage: value, ad_user_data: value, ad_personalization: value });
}

/** Runs in the page: one push to a dataLayer the page already has, as the site's own code would make it. */
function pushInPage(name, value) {
  const layer = window[name];
  if (!layer || typeof layer.push !== "function") return false;
  layer.push(value);
  return true;
}

async function start(tabId, url, providers = null, { reload = true, clearCookies = false, testMode = null, block = [], debug = false, gpc = false } = {}) {
  const u = new URL(url);
  const map = await active();
  if (map[tabId]) return { rec: map[tabId].rec };
  // First, and not caught: a recording that promised to keep test hits out must not start without the rules.
  await setRules(tabId, { testMode, block, debug, gpc });
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const host = u.hostname.replace(/^www\./, "");
  const rec = `${host}/${stamp}`;
  const { plans = {}, containers = {} } = await chrome.storage.local.get(["plans", "containers"]);
  await putRecording({ id: rec, host, site: u.origin, startedAt: now.getTime(), stoppedAt: null, lang: await language(), plan: plans[host] ?? null, gtm: containers[host] ?? null, providers: Array.isArray(providers) && providers.length ? providers.map(String) : null, ...(testMode ? { testMode } : {}), ...(block.length ? { blocked: block } : {}) });
  await prune(host);
  // With a reload the recording starts when the new page commits (see arm); without one it starts now.
  // In test mode no hit reaches the server container, so there is nothing to follow there.
  const server = testMode ? null : await connectServer(rec, host).catch(() => null);
  map[tabId] = { rec, origin: u.origin, host, armed: !(reload || clearCookies), ...(server ? { server } : {}), ...(gpc ? { gpc } : {}) };
  await setActive(map);
  if (clearCookies) await clearSite(u.origin);
  await snapshotCookies(rec, tabId, url);
  // A reload records the page from its first request, with the hook in place before the site's scripts run.
  if (reload || clearCookies) {
    await markLeaving(tabId);
    await chrome.tabs.reload(tabId);
  }
  else await record(rec, { kind: "step", action: "navigate", url, label: messages(await language()).extension.stepOpened(pathOf(url)) }, tabId);
  return { rec };
}

async function stop(tabId) {
  const map = await active();
  const a = map[tabId];
  if (!a) return { rec: null };
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (tab?.url) await snapshotCookies(a.rec, tabId, tab.url);
  await readPage(a.rec, tabId).catch(() => {});
  // The last hits' traces: the server records a hit once its sends are answered, so give it a moment.
  if (a.server) {
    clearTimeout(polls.get(a.rec));
    polls.delete(a.rec);
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await pollTraces(a.rec).catch(() => {});
    // Server-side GTM: the stream has had its moment for the last hits; the browser leaves preview mode.
    const s = (await chrome.storage.session.get(traceKey(a.rec)))[traceKey(a.rec)];
    if (s?.kind === "sgtm") {
      await chrome.storage.session.set({ [traceKey(a.rec)]: { ...s, closed: true } });
      await closePreview(s.url);
    }
    clearTimeout(polls.get(a.rec));
    polls.delete(a.rec);
    await chrome.storage.session.remove(traceKey(a.rec));
  }
  delete map[tabId];
  await setActive(map);
  await setRules(tabId).catch(() => {});
  const recording = await getRecording(a.rec);
  if (recording) await putRecording({ ...recording, stoppedAt: Date.now() });
  chrome.action.setBadgeText({ tabId, text: "" }).catch(() => {});
  return { rec: a.rec };
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  const fromExtensionPage = sender.id === chrome.runtime.id && String(sender.url ?? "").startsWith(chrome.runtime.getURL(""));
  // From bridge.js: an event the page hook saw. The page could send the same, so it is stored as data only.
  if (msg?.type === "page" && sender.tab && !fromExtensionPage) {
    recordingFor(sender.tab.id).then((a) => {
      if (!a || a.armed === false || !["push", "load", "message", "csp"].includes(msg.kind)) return;
      return record(a.rec, { kind: msg.kind, entry: msg.entry, frameUrl: String(msg.frameUrl ?? ""), top: sender.frameId === 0 }, sender.tab.id);
    }).catch(() => {});
    return false;
  }
  // From the page being left (relayLeavingInPage): a request it is sending. Used only to leave that request out.
  if (msg?.type === "leaving" && sender.tab && !fromExtensionPage) {
    const l = leaving.get(sender.tab.id);
    if (l && typeof msg.url === "string" && l.urls.size < 500) l.urls.add(msg.url);
    return false;
  }
  // From the panel, an extension page: only those may start or stop a recording, never a web page's content script.
  if (!fromExtensionPage) return false;
  const run = async () => {
    if (msg.type === "start") return start(msg.tabId, msg.url, msg.providers, { reload: msg.reload !== false, clearCookies: msg.clearCookies === true, testMode: ["all", "ads"].includes(msg.testMode) ? msg.testMode : null, block: Array.isArray(msg.block) ? msg.block.map(String) : [], debug: msg.debug === true, gpc: msg.gpc === true });
    // Start over: stop, then keep the recording in History or delete it, and optionally clear the site's cookies.
    if (msg.type === "reset") {
      const { rec } = await stop(msg.tabId);
      const id = rec ?? msg.rec;
      if (id && msg.keep === false) await deleteRecording(id);
      if (msg.clearCookies && msg.origin) await clearSite(msg.origin);
      return { rec: null };
    }
    if (msg.type === "stop") return stop(msg.tabId);
    if (msg.type === "step") {
      const a = await recordingFor(msg.tabId);
      if (!a) return { ok: false };
      // The step that ends gets the page's state as it was, the way the CLI reads it at the end of each step.
      await readPage(a.rec, msg.tabId).catch(() => {});
      await record(a.rec, { kind: "step", action: "manual", label: String(msg.label ?? "").slice(0, 120) }, msg.tabId);
      return { ok: true };
    }
    if (msg.type === "consentTest") {
      const a = await recordingFor(msg.tabId);
      if (!a) return { ok: false };
      const granted = msg.granted === true;
      await readPage(a.rec, msg.tabId).catch(() => {});
      // Its own step, marked: the choice came from the tester, so it says nothing about the site's banner.
      await record(a.rec, { kind: "step", action: "manual", consentTest: granted ? "granted" : "denied", label: messages(await language()).extension.stepConsentTest(granted) }, msg.tabId);
      await chrome.scripting.executeScript({ target: { tabId: msg.tabId, frameIds: [0] }, world: "MAIN", func: sendConsentInPage, args: [granted ? "granted" : "denied"] });
      return { ok: true };
    }
    if (msg.type === "testPush") {
      const a = await recordingFor(msg.tabId);
      const { value } = msg;
      const layer = String(msg.layer ?? "dataLayer");
      if (!a || !value || typeof value !== "object" || Array.isArray(value) || !/^[\w$]{1,60}$/.test(layer)) return { ok: false };
      await readPage(a.rec, msg.tabId).catch(() => {});
      // Its own step, marked: what follows comes from the tester, so it doesn't show that the site pushes this itself.
      await record(a.rec, { kind: "step", action: "manual", testPush: true, label: messages(await language()).extension.stepTestPush(String(value.event ?? "").slice(0, 60)) }, msg.tabId);
      const [done] = await chrome.scripting.executeScript({ target: { tabId: msg.tabId, frameIds: [0] }, world: "MAIN", func: pushInPage, args: [layer, value] }).catch(() => []);
      return { ok: done?.result === true };
    }
    if (msg.type === "state") return { recording: await recordingFor(msg.tabId) };
    // The ai tagging server for a site: test and save, forget, or say which one is saved (never its token).
    if (msg.type === "serverSave") {
      const test = await testServer(msg.url, String(msg.token ?? ""));
      if (!test.ok) return test;
      const { servers = {} } = await chrome.storage.local.get("servers");
      const saved = test.kind === "sgtm" ? { kind: "sgtm", url: test.url, ...test.preview } : { kind: "aits", url: test.url, token: String(msg.token) };
      await chrome.storage.local.set({ servers: { ...servers, [String(msg.host)]: saved } });
      return { ok: true, url: test.url, kind: saved.kind };
    }
    if (msg.type === "serverRemove") {
      const { servers = {} } = await chrome.storage.local.get("servers");
      delete servers[String(msg.host)];
      await chrome.storage.local.set({ servers });
      return { ok: true };
    }
    if (msg.type === "previews") return { previews: await previewsFound() };
    if (msg.type === "serverGet") { const srv = await serverFor(String(msg.host)); return { url: srv?.url ?? null, kind: srv?.kind ?? (srv ? "aits" : null) }; }
    if (msg.type === "active") return { active: await active() };
    return { error: "unknown message" };
  };
  run().then(reply, (err) => reply({ error: String(err?.message ?? err) }));
  return true;
});
