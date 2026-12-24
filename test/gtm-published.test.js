import { test } from "node:test";
import assert from "node:assert/strict";
import { fromPublished, isListener, readPublished } from "../src/gtm-published.js";
import { annotateFindings, containerTags, tagsByPush } from "../src/gtm.js";

// The forms seen in live gtm.js scripts, cut down to one of each. The strings hold braces and quotes on purpose.
const data = {
  resource: {
    version: "29",
    macros: [
      { function: "__e" },
      { function: "__v", vtp_dataLayerVersion: 2, vtp_setDefaultValue: false, vtp_name: "ecommerce.currency" },
      { function: "__k", vtp_decodeCookie: false, vtp_name: "consent" },
      { function: "__u", vtp_component: "PATH", vtp_enableMultiQueryKeys: false },
      { function: "__jsm", vtp_javascript: ["template", "(function(){return\"}\"})()"] },
      { function: "__v", vtp_dataLayerVersion: 1, vtp_name: "gtm.triggers" },
      { function: "__v", vtp_dataLayerVersion: 2, vtp_name: "plan", convert_undefined_to: "none" },
    ],
    tags: [
      { function: "__googtag", vtp_tagId: "G-TEST1", tag_id: 1 },
      { function: "__gaawe", vtp_eventName: ["macro", 0], vtp_measurementIdOverride: "G-TEST1", tag_id: 2 },
      { function: "__awct", vtp_conversionId: "123", vtp_conversionLabel: "AbC", consent: ["list", "ad_storage"], tag_id: 3 },
      { function: "__cvt_5RM3Q", vtp_eventName: "standard", vtp_standardEventName: "Purchase", vtp_pixelId: ["template", ["macro", 4], ",x"], tag_id: 4 },
      { function: "__paused", vtp_originalTagType: "html", tag_id: 5 },
      { function: "__lcl", vtp_uniqueTriggerId: "9_1", tag_id: 6 },
      { function: "__html", vtp_html: "<script>var a = \"{\";</script>", tag_id: 7 },
      { function: "__html", vtp_html: "<i></i>", tag_id: 8 },
    ],
    predicates: [
      { function: "_eq", arg0: ["macro", 0], arg1: "gtm.init" },
      { function: "_re", arg0: ["macro", 0], arg1: "^(add_to_cart|purchase)$" },
      { function: "_eq", arg0: ["macro", 0], arg1: "purchase" },
      { function: "_eq", arg0: ["macro", 1], arg1: "USD" },
      { function: "_cn", arg0: ["macro", 2], arg1: "ads:yes" },
      { function: "_cn", arg0: ["macro", 3], arg1: "/test/" },
      { function: "_eq", arg0: ["macro", 0], arg1: "gtm.linkClick" },
      { function: "_re", arg0: ["macro", 5], arg1: "(^$|((^|,)9_1($|,)))" },
      { function: "_eq", arg0: ["macro", 6], arg1: "none" },
    ],
    rules: [
      [["if", 0], ["add", 0, 5]], [["if", 1], ["unless", 5], ["add", 1]], [["if", 2], ["add", 2, 4]], [["if", 2, 3], ["add", 3]],
      [["if", 2, 4], ["add", 6]], [["if", 6, 7], ["add", 7]], [["if", 2, 3], ["block", 2]], [["if", 2, 8], ["add", 7]],
    ],
  },
  permissions: { __cvt_5RM3Q: { access_globals: { keys: [{ key: "fbq", read: true }] } } },
};
const script = `\n// Copyright\n(function(){\n\nvar data = ${JSON.stringify(data)};\n\nvar x = {"resource": 1}; })()`;
const live = readPublished(script);
const page = "https://shop.example.com/cart";
const push = (value, url = page) => ({ value, url });
const at = (pushes, i, lang) => Object.fromEntries((tagsByPush(fromPublished(live, lang), pushes, lang).get(i) ?? []).map((x) => [x.name, x]));

test("a published container is read from its script, without its JavaScript", () => {
  assert.equal(live.version, "29");
  assert.equal(live.tags.filter((t) => !isListener(t)).length, 7);
  assert.ok(!JSON.stringify(live).includes("vtp_javascript"));
  for (const bad of ["", null, "var data = {}", "<!doctype html>", '{"resource":{"version":"1"', '{"resource":{"tags":[]}}']) assert.equal(readPublished(bad), null);
});

test("its tags get names, platforms, events, consent and pause state", () => {
  const tags = containerTags(fromPublished(live));
  assert.deepEqual(tags.map((t) => t.name), ["Google tag: G-TEST1 (#1)", "GA4 event (#2)", "Google Ads conversion: 123/AbC (#3)", "Meta template: Purchase (#4)", "Custom HTML (#5)", "Custom HTML (#7)", "Custom HTML (#8)"]);
  assert.deepEqual(tags.map((t) => t.platform), ["ga4", "ga4", "google_ads", "meta", null, null, null]);
  assert.deepEqual(tags[1].events, ["add_to_cart", "purchase"], "an event taken from the trigger is every name it lists");
  assert.deepEqual(tags[2].consent, ["ad_storage"]);
  assert.equal(tags[4].paused, true);
  assert.equal(containerTags(fromPublished(live, "tr"))[1].name, "GA4 etkinliği (#2)");
});

test("each push says what its tags did, and what only the page can tell stays unknown", () => {
  const pushes = [push({ event: "gtm.init" }), push({ event: "purchase", ecommerce: { currency: "EUR" } })];
  assert.equal(at(pushes, 0)["Google tag: G-TEST1 (#1)"].fired, true);
  const p = at(pushes, 1);
  assert.equal(p["GA4 event (#2)"].fired, true);
  assert.equal(p["Google Ads conversion: 123/AbC (#3)"].fired, true);
  assert.equal(p["Meta template: Purchase (#4)"].fired, false);
  assert.match(p["Meta template: Purchase (#4)"].why, /ecommerce\.currency equal to "USD", the push had "EUR"/);
  assert.equal(p["Custom HTML (#5)"].why, "the tag is paused");
  assert.equal(p["Custom HTML (#7)"].fired, "unknown");
  assert.match(p["Custom HTML (#7)"].why, /cookie consent/);
  assert.equal(p["Custom HTML (#8)"].fired, "unknown", "a reformatted value is not guessed");
  const usd = at([push({ event: "purchase", ecommerce: { currency: "USD" } }, "https://shop.example.com/test/")], 0);
  assert.equal(usd["Meta template: Purchase (#4)"].fired, true);
  assert.match(usd["Google Ads conversion: 123/AbC (#3)"].why, /blocked by exception/);
  assert.equal(usd["GA4 event (#2)"].fired, false, "an unless condition stops the tag");
});

test("a click trigger knows its own clicks", () => {
  assert.equal(at([push({ event: "gtm.linkClick", "gtm.triggers": "9_1" })], 0)["Custom HTML (#8)"].fired, true);
  assert.equal(at([push({ event: "gtm.linkClick", "gtm.triggers": "8_8" })], 0)["Custom HTML (#8)"].fired, false);
});

test("findings name the published tag, and never claim that none sends the event", () => {
  const run = { journeyId: "recording", viewport: "desktop", dataLayerLog: [push({ event: "purchase" })] };
  const f = (platform, event) => ({ journey: "recording", viewport: "desktop", severity: "broken", check: "x", platform, event });
  const [ads, other] = annotateFindings([f("google_ads", "conversion:AbC"), f("tiktok", "CompletePayment")], fromPublished(live), [run]);
  assert.equal(ads.gtm[0].name, "Google Ads conversion: 123/AbC (#3)");
  assert.equal(other.gtm, undefined);
});

test("an export's Google Ads conversion tags are matched to conversion hits by label", () => {
  const tag = (name, label) => ({ tagId: name, name, type: "awct", parameter: [{ key: "conversionId", value: "1" }, { key: "conversionLabel", value: label }], firingTriggerId: ["2147479553"] });
  const container = { containerVersion: { tag: [tag("Sale", "AbC"), tag("Lead", "XyZ"), tag("Any", "{{Label}}")], trigger: [], variable: [] } };
  const [f] = annotateFindings([{ journey: "j", viewport: "desktop", severity: "broken", check: "x", platform: "google_ads", event: "conversion:AbC" }], container, []);
  assert.deepEqual(f.gtm.map((t) => t.name), ["Sale", "Any"]);
});
