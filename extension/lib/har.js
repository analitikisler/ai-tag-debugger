// The recorded tracking requests as a HAR 1.2 file, which browser developer tools and proxies open. User data is
// redacted first, as in every export. What a recording does not hold (headers, answers, timings) is left empty.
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
