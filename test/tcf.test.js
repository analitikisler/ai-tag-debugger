import { test } from "node:test";
import assert from "node:assert/strict";
import { checkRun } from "../src/checks.js";
import { cmpFacts } from "../src/cmp.js";
import { messages } from "../src/i18n.js";
import { copyCore } from "../scripts/extension.js";
import { isCollectionEndpoint, providerOf } from "../src/parsers.js";
import { noteTcf, refusedAt, tcfInPage } from "../src/tcf.js";

await copyCore(); // extension/lib imports the shared modules from extension/core/
const { buildRun } = await import("../extension/lib/run.js");
const { harJson } = await import("../extension/lib/har.js");
const { blockRules, platformPatterns } = await import("../extension/lib/testmode.js");
const { OFFERED } = await import("../extension/panel/model.js");

const SITE = "https://shop.example.com/";
const REFUSED = { applies: true, purposes: [], vendors: {} };
const ALL = { applies: true, purposes: [1, 2, 3, 4], vendors: { 755: true, 91: true, 42: true, 164: true, 793: true } };
const CRITEO = "https://sslwidget.criteo.com/event?a=1&p0=e%3Dvh";
const ADS = "https://www.google.com/pagead/1p-conversion/123/?label=a&gcs=G111";
const runOf = (requests, pages, extra = {}) => buildRun([
  { t: 1, seq: 1, kind: "step", action: "navigate", url: SITE, label: "Home" },
  ...requests.map(([t, url, more], i) => ({ t, seq: 10 + i, kind: "request", requestId: `r${i}`, method: "GET", type: "image", url, ...more })),
  ...pages.map((p, i) => ({ seq: 50 + i, kind: "page", registry: [], preloads: [], ...p })),
], { site: SITE, ...extra });
const checksOf = (run) => checkRun({ events: [] }, run).map((f) => f.check).filter((c) => /^(tcf|gpc)/.test(c));

test("the page's TCF state is read once, by purpose and vendor, without the consent string", async () => {
  const removed = [];
  globalThis.window = { __tcfapi: (cmd, v, cb, arg) => {
    if (cmd === "removeEventListener") removed.push(arg);
    else cb({ listenerId: 4, gdprApplies: true, tcString: "SECRET", purpose: { consents: { 1: true, 2: false } }, vendor: { consents: { 91: true }, legitimateInterests: { 42: true } } }, true);
  } };
  const state = await tcfInPage();
  delete globalThis.window;
  assert.deepEqual([state.applies, state.purposes, state.vendors], [true, [1], { 755: false, 91: true, 42: true, 164: false, 793: false }]);
  assert.deepEqual(removed, [4]);
  assert.ok(!JSON.stringify(state).includes("SECRET"));
});

test("a refusal counts only between two readings that both say it", () => {
  const log = [];
  for (const [t, s] of [[10, REFUSED], [20, REFUSED], [30, ALL], [40, REFUSED]]) noteTcf(log, { t, ...s }, 0);
  assert.deepEqual(log.map((s) => s.until), [20, 30, 40]);
  const no = (s) => !s.purposes.includes(1);
  assert.ok(refusedAt(log, 15, no));
  assert.equal(refusedAt(log, 25, no), null, "accepted somewhere in between");
  assert.equal(refusedAt(log, 35, no), null, "withdrawn somewhere in between");
  assert.equal(refusedAt(log, 45, no), null, "never read after this");
});

test("Google granted while TCF refuses storage, and a vendor refused by name, are findings", () => {
  assert.deepEqual(checksOf(runOf([[5, ADS]], [{ t: 9, tcf: { t: 9, ...REFUSED } }])), ["tcf_mismatch"]);
  assert.deepEqual(checksOf(runOf([[5, CRITEO]], [{ t: 9, tcf: { t: 9, ...ALL, vendors: { ...ALL.vendors, 91: false } } }])), ["tcf_vendor_refused"]);
  assert.deepEqual(checksOf(runOf([[5, ADS], [5, CRITEO]], [{ t: 9, tcf: { t: 9, ...ALL } }])), []);
  assert.deepEqual(checksOf(runOf([[5, ADS], [5, CRITEO]], [{ t: 9, tcf: { t: 9, ...REFUSED, applies: false } }])), [], "GDPR does not apply");
  assert.deepEqual(checksOf(runOf([[5, ADS]], [])), []);
  const run = runOf([], [{ t: 9, tcf: { t: 9, ...ALL } }]);
  for (const lang of ["en", "tr"]) assert.ok(cmpFacts(messages(lang), [run]).facts.some((f) => f.includes("(1, 2, 3, 4)")));
});

test("with Global Privacy Control on, ad hits without a limited-use flag are named", () => {
  const meta = "https://www.facebook.com/tr/?id=1&ev=PageView";
  assert.deepEqual(checksOf(runOf([[5, meta]], [{ t: 9, gpc: true }])), ["gpc_ad_hits"]);
  assert.deepEqual(checksOf(runOf([[5, `${meta}&dpo=LDU&dpoco=0`], [5, `${ADS}&rdp=1`]], [{ t: 9, gpc: true }])), []);
  assert.deepEqual(checksOf(runOf([[5, meta]], [{ t: 9 }])), []);
});

test("every platform offered can be blocked, by its own requests only", () => {
  const hits = { ga4: "https://region1.google-analytics.com/g/collect?v=2&tid=G-X", google_ads: ADS, meta: "https://connect.facebook.net/en_US/fbevents.js", criteo: CRITEO, tiktok: "https://analytics.tiktok.com/api/v2/pixel", hotjar: "https://static.hotjar.com/c/hotjar-1.js", x: "https://t.co/i/adsct?x=1" };
  const matches = (key, url) => platformPatterns(key).some((p) => new RegExp(p, "i").test(url));
  for (const key of OFFERED) {
    assert.ok(platformPatterns(key).length, key);
    for (const [other, url] of Object.entries(hits)) assert.equal(matches(key, url), key === other, `${key} on ${url}`);
    for (const url of ["https://www.googletagmanager.com/gtm.js?id=GTM-1", "https://www.googletagmanager.com/gtag/js?id=G-X", SITE, "https://notcriteo.com/", "https://shop.example.com/?u=https://www.criteo.com/"]) assert.ok(!matches(key, url), `${key} on ${url}`);
  }
  const rules = blockRules(3, 40, ["meta", "ga4"]);
  assert.deepEqual(rules.map((r) => r.id), [40, 41, 42]);
  assert.ok(rules.every((r) => r.action.type === "block" && r.condition.tabIds[0] === 3 && !r.condition.resourceTypes.includes("main_frame")));
  assert.match(runOf([], [], { blocked: ["meta"] }).note, /blocked in this tab/);
});

test("the HAR holds each request with its step, body and status, and no user data", () => {
  const url = "https://www.facebook.com/tr/?id=1&ev=Lead&ud[em]=jane@mail.example";
  assert.ok(providerOf(url) && isCollectionEndpoint(url));
  const run = runOf([[1000, url], [2000, "https://region1.google-analytics.com/g/collect?v=2&tid=G-X", { method: "POST", body: "en=purchase&ep.email=jane@mail.example" }]], []);
  const { log } = JSON.parse(harJson(run, { version: "1.0.0" }));
  assert.deepEqual([log.version, log.pages.length, log.entries.length], ["1.2", 1, 2]);
  assert.deepEqual([log.entries[1].pageref, log.entries[1].request.method, log.entries[1].startedDateTime], [log.pages[0].id, "POST", "1970-01-01T00:00:02.000Z"]);
  assert.match(log.entries[1].request.postData.text, /en=purchase/);
  assert.equal(log.entries[0].request.queryString.find((q) => q.name === "ev").value, "Lead");
  assert.ok(!JSON.stringify(log).includes("jane"));
});
