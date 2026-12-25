import { test } from "node:test";
import assert from "node:assert/strict";
import { checkRun } from "../src/checks.js";
import { computeMetrics } from "../src/metrics.js";
import { copyCore } from "../scripts/extension.js";

await copyCore(); // extension/lib imports the shared modules from extension/core/
const { buildRun } = await import("../extension/lib/run.js");
const { harJson, readHar } = await import("../extension/lib/har.js");
const { debugRule, isDebugRewrite, GA4_PATTERN } = await import("../extension/lib/testmode.js");
const opened = (path) => `Opened ${path}`;

const at = (s) => `2026-12-20T10:00:${String(s).padStart(2, "0")}.000Z`;
const entry = (s, url, { method = "GET", status = 200, mime = "", type, body, headers = [], error } = {}) => ({
  startedDateTime: at(s), ...(type ? { _resourceType: type } : {}),
  request: { method, url, headers: [{ name: "Cookie", value: "session=SECRET" }, ...headers], cookies: [], ...(body ? { postData: { mimeType: "text/plain", text: body } } : {}) },
  response: { status, content: { mimeType: mime, text: "<p>SECRET</p>" }, ...(error ? { _error: error } : {}) },
});
const har = (entries) => JSON.stringify({ log: { version: "1.2", entries } });
const runOf = (read) => buildRun(read.events, { site: read.site, startedAt: read.startedAt, imported: "x.har" });
const GA4 = "https://region1.google-analytics.com/g/collect?v=2&tid=G-X&cid=1.2&dl=https%3A%2F%2Fshop.example.com%2F";

test("a HAR from developer tools becomes pages, hits and statuses, and keeps nothing else", () => {
  const read = readHar(har([
    entry(3, "https://shop.example.com/thanks", { mime: "text/html; charset=utf-8", type: "document" }),
    entry(1, "https://shop.example.com/", { mime: "text/html", type: "document" }),
    entry(1, "https://shop.example.com/app.js", { mime: "text/javascript", type: "script" }),
    entry(2, "https://widget.example.net/frame", { mime: "text/html", type: "document", headers: [{ name: "Sec-Fetch-Dest", value: "iframe" }] }),
    entry(2, `${GA4}&en=page_view`, { status: 204, type: "ping" }),
    entry(4, GA4, { method: "POST", status: 204, body: "en=purchase&ep.transaction_id=T1&epn.value=5\r\nen=scroll" }),
    entry(5, "https://www.facebook.com/tr/?id=1&ev=Purchase", { status: 0, error: "net::ERR_BLOCKED_BY_CLIENT" }),
  ]), { opened });
  assert.equal(read.site, "https://shop.example.com");
  assert.ok(!JSON.stringify(read).includes("SECRET"));
  const run = runOf(read);
  assert.deepEqual(run.steps.map((s) => s.label), ["Opened /", "Opened /thanks"]);
  assert.deepEqual(run.hits.map((h) => [h.step, h.name]), [[0, "page_view"], [1, "purchase"], [1, "scroll"], [1, "Purchase"]]);
  assert.deepEqual(run.network.map((c) => c.status), [204, 204, "failed"]);
  const checks = checkRun({ events: [] }, run).map((f) => f.check);
  assert.ok(checks.includes("purchase_currency_missing"), String(checks));
  assert.ok(checks.includes("hit_blocked"));
});

test("a HAR from a proxy has no page: the site comes from the hit, and one step holds it all", () => {
  const read = readHar(har([entry(1, `${GA4}&en=page_view`, { status: 204 })]), { opened });
  assert.equal(read.site, "https://shop.example.com");
  assert.equal(runOf(read).steps.length, 1);
  assert.equal(readHar(har([entry(1, "https://www.facebook.com/tr/?id=1&ev=Lead", { headers: [{ name: "Referer", value: "https://shop.example.com/a" }] })]), { opened }).site, "https://shop.example.com");
});

test("requests alone claim nothing about consent commands or the visitor's choice", () => {
  const read = readHar(har([entry(1, "https://shop.example.com/", { mime: "text/html" }), entry(2, "https://www.facebook.com/tr/?id=1&ev=Lead")]), { opened });
  const plan = { events: [], consent_mode: true };
  const consent = (run) => checkRun(plan, run).map((f) => f.check).filter((c) => /consent/.test(c));
  const run = runOf(read);
  assert.deepEqual(consent(run), []);
  assert.deepEqual(consent({ ...run, requestsOnly: undefined }).sort(), ["before_consent", "consent_default_missing"]);
  const { consent: c } = computeMetrics({ plan, runs: [run], findings: checkRun(plan, run) });
  assert.deepEqual([c.status, c.consentMode.defaultPresent], ["unknown", null]);
});

test("what is not a usable HAR says why", () => {
  assert.equal(readHar("nope", { opened }).error, "harInvalid");
  assert.equal(readHar('{"log":{}}', { opened }).error, "harInvalid");
  assert.equal(readHar(har([null, {}, entry(1, "https://shop.example.com/", { mime: "text/html" })]), { opened }).error, "harEmpty");
  assert.equal(readHar(har([entry(1, "https://www.facebook.com/tr/?id=1&ev=Lead")]), { opened }).error, "harNoSite");
});

test("an exported HAR opens again with the same hits", () => {
  const run = runOf(readHar(har([entry(1, "https://shop.example.com/", { mime: "text/html", type: "document" }), entry(2, `${GA4}&en=page_view`, { status: 204 }), entry(3, GA4, { method: "POST", status: 503, body: "en=purchase&epn.value=5" })]), { opened }));
  const again = runOf(readHar(harJson(run, { version: "1" }), { opened }));
  assert.deepEqual(again.hits.map((h) => [h.name, h.t]), run.hits.map((h) => [h.name, h.t]));
  assert.deepEqual(again.network.map((c) => c.status), [204, 503]);
});

test("only a rewrite that adds the DebugView marks to a GA4 hit counts as one", () => {
  const marked = `${GA4}&_dbg=1&ep.debug_mode=true`;
  assert.ok(isDebugRewrite(GA4, marked));
  assert.ok(!isDebugRewrite(marked, marked));
  assert.ok(!isDebugRewrite("https://www.google-analytics.com/g/collect?v=2", marked), "another host is the platform's own redirect");
  assert.equal(debugRule(3, 9).condition.regexFilter, GA4_PATTERN);
  assert.deepEqual(debugRule(3, 9).condition.tabIds, [3]);
});
