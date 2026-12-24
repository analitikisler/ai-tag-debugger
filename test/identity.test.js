// Who a hit belongs to: the client ID against the cookie, across domains, and the customer data conversions carry.
import test from "node:test";
import assert from "node:assert/strict";
import { checkRun } from "../src/checks.js";
import { redactParams } from "../src/redact.js";
import { copyCore } from "../scripts/extension.js";

await copyCore();
const { buildRun } = await import("../extension/lib/run.js");

const ga4 = (cid, over = {}) => ({ platform: "ga4", name: "page_view", id: "G-1", step: 0, t: 1, url: "https://www.google-analytics.com/g/collect?v=2", params: { page_location: "https://shop.com/" }, protocol: { cid }, consent: { analytics_storage: "granted" }, ...over });
const run = (over) => ({ journeyId: "j", viewport: "desktop", completed: true, steps: [{ index: 0, label: "Home", identity: { ga_client_id: "1.1" } }], hits: [], dataLayerLog: [], network: [], cookieLog: [], cookieChanges: [], consentStep: null, ...over });
const found = (r, ...checks) => checkRun({ events: [] }, r).filter((f) => checks.includes(f.check)).map((f) => `${f.severity}:${f.check}`);

test("a hit whose client ID is not the cookie's is reported, unless something explains it", () => {
  const of = (over) => found(run(over), "client_id_mismatch");
  assert.deepEqual(of({ hits: [ga4("1.1"), ga4("2.2", { id: "G-2" })] }), ["warning:client_id_mismatch"]);
  assert.deepEqual(of({ hits: [ga4("1.1")] }), []);
  assert.deepEqual(of({ hits: [ga4("2.2", { consent: { analytics_storage: "denied" } })] }), [], "a cookieless ping has a fresh ID");
  assert.deepEqual(of({ hits: [ga4("2.2", { frame: { host: "widget.com" } })] }), [], "a frame has cookies of its own");
  for (const name of ["FPID", "shop_ga"]) assert.deepEqual(of({ hits: [ga4("2.2")], cookieLog: [{ name, domain: "shop.com", step: 0 }] }), [], name);
  assert.deepEqual(of({ hits: [ga4("2.2")], steps: [{ index: 0, label: "Home" }] }), [], "no cookie, nothing to compare with");
});

test("one property under a new client ID on a second domain is a lost link", () => {
  const there = (cid, over) => ga4(cid, { params: { page_location: "https://pay.example/cart" }, ...over });
  const of = (hits) => found(run({ hits }), "cross_domain_split", "client_id_mismatch");
  assert.deepEqual(of([ga4("1.1"), there("2.2"), there("2.2")]), ["warning:cross_domain_split"]);
  assert.deepEqual(of([ga4("1.1"), there("1.1")]), [], "the _gl parameter carried it");
  assert.deepEqual(of([ga4("1.1"), there("2.2", { frame: { host: "pay.example" } })]), [], "an embedded page is not a visit to it");
  assert.deepEqual(of([ga4("1.1"), ga4("1.1", { params: { page_location: "https://www.shop.com/a" } })]), []);
  const steps = [{ index: 0, label: "A", url: "https://shop.com/", identity: { ga_client_id: "1.1" } }, { index: 1, label: "B", url: "https://pay.example/", identity: { ga_client_id: "2.2" } }];
  assert.deepEqual(found(run({ steps, hits: [ga4("1.1"), there("2.2", { step: 1 })] }), "client_id_changed", "cross_domain_split"), ["warning:cross_domain_split"], "said once");
});

test("a conversion with no customer data on any hit of its platform is noted", () => {
  const meta = (name, over) => ({ platform: "meta", name, step: 0, t: 1, url: "https://www.facebook.com/tr", params: { value: "5", currency: "EUR" }, ...over });
  const of = (over) => found(run(over), "user_data_missing");
  assert.deepEqual(of({ hits: [meta("Purchase")] }), ["info:user_data_missing"]);
  assert.deepEqual(of({ hits: [meta("PageView")] }), []);
  assert.deepEqual(of({ hits: [meta("PageView", { userData: { fields: ["ud[em]"], plain: [] } }), meta("Purchase")] }), []);
  const ads = { platform: "google_ads", name: "conversion:AbC", step: 0, t: 1, url: "https://www.googleadservices.com/pagead/conversion/1/", params: { value: "5" } };
  assert.deepEqual(of({ hits: [ads] }), ["info:user_data_missing"]);
  assert.deepEqual(of({ hits: [{ ...ads, consent: { ad_user_data: "denied" } }] }), [], "not without consent");
  assert.deepEqual(of({ hits: [ads], network: [{ url: "https://www.google.com/pagead/form-data/1?em=x", provider: "google_ads", step: 0 }] }), [], "sent apart");
});

test("customer data hashed with MD5 or SHA-1 is reported, a SHA-256 or a user ID is not", () => {
  const wrong = (params) => { const f = { fields: [], plain: [] }; redactParams(params, f); return f.misHashed ?? []; };
  assert.deepEqual(wrong({ "ud[em]": "a".repeat(32), "ud[ph]": "b".repeat(40), "ud[fn]": "c".repeat(64), "ud[external_id]": "d".repeat(32) }), ["ud[em]", "ud[ph]"]);
  const hit = (platform) => ({ platform, name: "Purchase", step: 0, t: 1, url: "https://x.example/", params: {}, userData: { fields: ["em"], plain: [], misHashed: ["em"] } });
  assert.deepEqual(found(run({ hits: [hit("meta"), hit("criteo")] }), "user_data_hash"), ["warning:user_data_hash"]);
});

test("a plain email is expected in a customer profile tool, not on an ad platform", () => {
  const hit = (platform) => ({ platform, name: "identify", step: 0, t: 1, url: "https://x.example/", params: {}, userData: { fields: ["email"], plain: ["email"] } });
  assert.deepEqual(found(run({ hits: [hit("segment"), hit("amplitude"), hit("mixpanel")] }), "pii"), []);
  assert.deepEqual(found(run({ hits: [hit("tiktok")] }), "pii"), ["risk:pii"]);
});

test("a recording keeps the client ID per step and marks the tester's own pushes", () => {
  const page = (t, path) => ({ t, kind: "step", action: "navigate", url: `https://shop.com${path}`, label: path });
  const ids = (t, id) => ({ t, kind: "cookies", cookies: [], identity: { ga_client_id: id } });
  const r = buildRun([ids(0, "1.1"), page(1, "/"), page(5000, "/a"), ids(6000, "2.2"), { t: 7000, kind: "step", action: "manual", testPush: true, label: "Test push: x" }], { site: "https://shop.com" });
  assert.ok(checkRun({ events: [] }, r).some((f) => f.check === "client_id_changed"));
  assert.equal(r.steps.at(-1).testPush, true);
  assert.match(r.note, /sent from the extension/);
});
