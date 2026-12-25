// HAR 1.2, the format browser developer tools and proxies save. Out: the recorded tracking requests. In: a file from
// another browser, phone or person, checked like a recording. User data is redacted on the way out, as in every export. What a recording does not hold (headers, answers, timings) is left empty.
import { providerOf } from "../core/parsers.js";
import { NOT_FAILED } from "./failures.js";
import { redactRun } from "./run.js";

const queryOf = (url) => { try { return [...new URL(url).searchParams].map(([name, value]) => ({ name, value })); } catch { return []; } };
const time = (t) => new Date(t ?? 0).toISOString();
const mimeOf = (body) => (/^\s*[{[]/.test(body) ? "application/json" : "text/plain");

export function harJson(run, { version }) {
  const safe = redactRun(run);
  const first = safe.steps[0]?.t ?? safe.startedAt;
  return JSON.stringify({
    log: {
      version: "1.2",
      creator: { name: "ai tag debugger", version },
      pages: safe.steps.map((s) => ({ id: `step_${s.index}`, title: s.label, startedDateTime: time(s.t ?? first), pageTimings: {} })),
      entries: safe.network.map((c) => {
        const status = typeof c.status === "number" ? c.status : 0;
        return {
          pageref: `step_${c.step}`, startedDateTime: time(c.t), time: 0,
          request: {
            method: c.method || "GET", url: c.url, httpVersion: "", cookies: [], headers: [], queryString: queryOf(c.url), headersSize: -1, bodySize: -1,
            ...(c.postData ? { postData: { mimeType: mimeOf(c.postData), text: c.postData } } : {}),
          },
          response: { status, statusText: "", httpVersion: "", cookies: [], headers: [], content: { size: 0, mimeType: "" }, redirectURL: "", headersSize: -1, bodySize: -1, ...(c.error ? { _error: c.error } : {}) },
          cache: {}, timings: { send: 0, wait: 0, receive: 0 },
          ...(c.blocked ? { comment: "Answered in the browser: not sent." } : {}),
        };
      }),
    },
  }, null, 2);
}

const webUrl = (v) => { try { const u = new URL(v); return /^https?:$/.test(u.protocol) ? u : null; } catch { return null; } };
const headerOf = (req, name) => (Array.isArray(req.headers) ? req.headers : []).find((h) => String(h?.name).toLowerCase() === name)?.value;
const bodyOf = (post) => {
  if (typeof post?.text === "string" && post.text) return post.text;
  return Array.isArray(post?.params) && post.params.length ? new URLSearchParams(post.params.map((p) => [String(p.name), String(p.value ?? "")])).toString() : null;
};

/**
 * A HAR file (browser developer tools, Charles, Proxyman, …) as a recording's events: { site, startedAt, endedAt,
 * events }, or { error } with a message key. Only page addresses and tracking requests are read; everything else in
 * the file, its cookies, headers and answers included, is left behind. opened: the name of a page's step.
 */
export function readHar(text, { opened }) {
  let entries;
  try { entries = JSON.parse(text).log.entries; } catch { return { error: "harInvalid" }; }
  if (!Array.isArray(entries)) return { error: "harInvalid" };
  const events = [];
  let site = null;
  let first = null; // the page the first tracking request names, for a file without any page
  const list = entries.map((e) => ({ e, t: Date.parse(e?.startedDateTime), u: webUrl(e?.request?.url) })).filter((x) => x.u && Number.isFinite(x.t)).sort((a, b) => a.t - b.t);
  list.forEach(({ e, t, u }, i) => {
    const req = e.request;
    const status = Number(e.response?.status) || 0;
    const dest = headerOf(req, "sec-fetch-dest");
    const html = /^text\/html/i.test(e.response?.content?.mimeType ?? "");
    // Without a type or a Sec-Fetch-Dest header, a page is an HTML answer to a GET that is no tracking request.
    const framed = dest ? dest !== "document" : false;
    const page = !framed && status >= 200 && status < 300 && req.method === "GET" && !providerOf(u.href) && (dest === "document" || (html && (e._resourceType ? e._resourceType === "document" : true)));
    if (page) {
      site ??= u.origin;
      events.push({ t, seq: i, kind: "step", action: "navigate", url: u.href, label: opened(u.pathname) });
      return;
    }
    if (!providerOf(u.href)) return;
    first ??= webUrl(u.searchParams.get("dl")) ?? webUrl(headerOf(req, "referer"));
    const body = req.method === "POST" ? bodyOf(req.postData) : null;
    const requestId = `har${i}`;
    events.push({ t, seq: i, kind: "request", requestId, url: u.href, method: String(req.method ?? "GET"), type: String(e._resourceType ?? "other"), ...(body !== null ? { body } : {}) });
    const error = [e.response?._error, e._error].find((x) => typeof x === "string" && x.startsWith("net::"));
    events.push({ t, seq: i, kind: "status", requestId, status: status || (error && !NOT_FAILED.test(error) ? "failed" : "aborted"), ...(!status && error && !NOT_FAILED.test(error) ? { error } : {}) });
  });
  if (!events.some((e) => e.kind === "request")) return { error: "harEmpty" };
  site ??= first?.origin ?? null;
  if (!site) return { error: "harNoSite" };
  return { site, startedAt: events[0].t, endedAt: events.at(-1).t, events };
}
