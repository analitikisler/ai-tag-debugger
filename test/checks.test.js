import { test } from "node:test";
import assert from "node:assert/strict";
import { checkRun, groupFindings } from "../src/checks.js";

const plan = {
  consent_mode: true,
  events: [
    { platform: "ga4", name: "purchase", journeys: ["checkout"], required_params: ["value", "currency"] },
    { platform: "ga4", name: "add_to_cart" },
    { platform: "meta", name: "PageView" },
  ],
};

const run = (over) => ({
  journeyId: "checkout",
  viewport: "mobile",
  completed: true,
  steps: [{ index: 0, label: "start" }, { index: 1, label: "Open home" }, { index: 2, label: "Accept", acceptsConsent: true }, { index: 3, label: "Add" }, { index: 4, label: "Pay" }],
  consentStep: 2,
  dataLayerLog: [{ step: 1, value: ["consent", "default", { ad_storage: "denied" }] }],
  hits: [],
  ...over,
});

const hit = (platform, name, step, params = {}, extra = {}) => ({ platform, name, step, params, url: "https://x/", ...extra });

test("flags missing params, duplicates, early pixels and missing events", () => {
  const findings = checkRun(plan, run({
    hits: [
      hit("meta", "PageView", 1),
      hit("ga4", "add_to_cart", 3),
      hit("ga4", "add_to_cart", 3),
      hit("ga4", "purchase", 4, { currency: "EUR" }),
    ],
  }));
  const checks = findings.map((f) => `${f.severity}:${f.check}:${f.event ?? ""}`);
  assert.ok(checks.includes("broken:missing_params:purchase"));
  assert.ok(checks.includes("warning:duplicate:add_to_cart"));
  assert.ok(checks.includes("risk:before_consent:PageView"));
});

test("does not flag Google hits sent with denied consent before acceptance", () => {
  const findings = checkRun(plan, run({ hits: [hit("ga4", "add_to_cart", 1, {}, { consent: { ad_storage: "denied", analytics_storage: "denied" } })] }));
  assert.ok(!findings.some((f) => f.check === "before_consent"));
});

test("reports a missing event as info when the journey stopped early", () => {
  const findings = checkRun(plan, run({ completed: false, note: "Payment needed a real card", hits: [hit("ga4", "add_to_cart", 3)] }));
  const missing = findings.find((f) => f.check === "missing_event" && f.event === "purchase");
  assert.equal(missing.severity, "info");
  assert.ok(findings.some((f) => f.check === "journey_incomplete"));
});

test("flags a missing consent default and email addresses in hits", () => {
  const findings = checkRun(plan, run({
    dataLayerLog: [],
    hits: [hit("ga4", "add_to_cart", 3, { user: "jane@example.com" })],
  }));
  assert.ok(findings.some((f) => f.check === "consent_default_missing"));
  assert.ok(findings.some((f) => f.check === "pii"));
});

test("a consent default pushed after a Google hit on the same step is late", () => {
  const late = checkRun(plan, run({
    dataLayerLog: [{ step: 0, t: 900, value: ["consent", "default", { ad_storage: "denied" }] }],
    hits: [hit("ga4", "page_view", 0, {}, { t: 100 })],
  }));
  assert.ok(late.some((f) => f.check === "consent_default_late"));
  const early = checkRun(plan, run({
    dataLayerLog: [{ step: 0, t: 100, value: ["consent", "default", { ad_storage: "denied" }] }],
    hits: [hit("ga4", "page_view", 0, {}, { t: 900 }), hit("meta", "PageView", 0, {}, { t: 50 })],
  }));
  assert.ok(!early.some((f) => f.check === "consent_default_late"), "only Google hits count, and this one came after the default");
});

test("groups the same problem across viewports", () => {
  const a = checkRun(plan, run({ viewport: "desktop", hits: [hit("meta", "PageView", 1)] }));
  const b = checkRun(plan, run({ viewport: "mobile", hits: [hit("meta", "PageView", 1)] }));
  const grouped = groupFindings([...a, ...b]).filter((f) => f.check === "before_consent");
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].where.length, 2);
});

test("writes finding texts in Turkish with --lang tr", () => {
  const findings = checkRun(plan, run({ hits: [hit("ga4", "purchase", 4, { currency: "EUR" })] }), { lang: "tr" });
  const missing = findings.find((f) => f.check === "missing_params");
  assert.equal(missing.detail, '"purchase" olayı "value" parametresi olmadan gönderildi.');
});

test("the duplicate check counts per page load, so a step that loads a new page doesn't add up both pages", async () => {
  const { checkRun } = await import("../src/checks.js");
  const hit = (p) => ({ platform: "ga4", name: "page_view", params: {}, url: `https://region1.google-analytics.com/g/collect?v=2&en=page_view&_p=${p}`, step: 1 });
  const run = (hits) => ({ journeyId: "j", viewport: "desktop", completed: true, hits, steps: [{ index: 0, label: "start" }, { index: 1, label: "Open privacy" }], consentStep: null, dataLayerLog: [] });
  const dup = (hits) => checkRun({ events: [] }, run(hits)).filter((f) => f.check === "duplicate");
  assert.equal(dup([hit("a"), hit("b")]).length, 0);
  assert.equal(dup([hit("a"), hit("a")]).length, 1);
});

test("unnamed TikTok pings are not reported as duplicates, named ones still are", () => {
  const tt = (name) => ({ platform: "tiktok", name, params: {}, url: "https://analytics.tiktok.com/api/v2/pixel", step: 1 });
  const base = { journeyId: "j", viewport: "desktop", completed: true, steps: [{ index: 0, label: "start" }, { index: 1, label: "Open home" }], consentStep: 1, dataLayerLog: [] };
  const dup = (hits) => checkRun({ events: [] }, { ...base, hits }).filter((f) => f.check === "duplicate");
  assert.equal(dup([tt("(unnamed)"), tt("(unnamed)"), tt("(unnamed)")]).length, 0);
  assert.equal(dup([tt("AddToCart"), tt("AddToCart")]).length, 1);
});

test("hits of one event with different contents are separate events; the same contents twice is a duplicate", () => {
  const promo = (name, ts) => ({ platform: "ga4", name: "view_promotion", id: "G-1", params: { promotion_name: name, items: `id${name}`, timestamp: ts }, url: "https://www.google-analytics.com/g/collect?_p=1", step: 1 });
  const base = { journeyId: "j", viewport: "desktop", completed: true, steps: [{ index: 0, label: "start" }, { index: 1, label: "Home" }], consentStep: 1, dataLayerLog: [] };
  const dup = (hits) => checkRun({ events: [] }, { ...base, hits }).filter((f) => f.check === "duplicate");
  assert.equal(dup([promo("A", 1), promo("B", 2), promo("C", 3)]).length, 0, "three banners");
  assert.equal(dup([promo("A", 1), promo("A", 2)]).length, 1, "one banner sent twice, a moment apart");
});

test("finds planned events under site-specific names and parameter aliases", () => {
  const p = { events: [
    { platform: "ga4", name: "add_to_cart", required_params: ["value", "items"] },
    { platform: "ga4", name: "purchase", required_params: ["transaction_id", "value"], aliases: ["order_done"] },
  ] };
  const findings = checkRun(p, run({
    hits: [
      hit("ga4", "dl_add_to_cart", 3, { revenue: "10", products: "x" }),
      hit("ga4", "order_done", 4, { order_id: "A1", value: "10" }),
    ],
  }));
  const checks = findings.map((f) => `${f.check}:${f.event ?? ""}`);
  assert.ok(!checks.some((c) => c.startsWith("missing_event")), checks.join());
  assert.ok(!checks.some((c) => c.startsWith("missing_params")), checks.join());
  assert.ok(!checks.some((c) => c.startsWith("unplanned_events")), checks.join());
});

test("addToCart, Add To Cart and transaction match, but a different event does not", () => {
  const p = { events: [{ platform: "ga4", name: "add_to_cart" }, { platform: "ga4", name: "purchase" }] };
  for (const name of ["addToCart", "Add To Cart", "dl_add_to_cart"]) {
    assert.ok(!checkRun(p, run({ hits: [hit("ga4", name, 3), hit("ga4", "transaction", 4)] })).some((f) => f.check === "missing_event"), name);
  }
  assert.ok(checkRun(p, run({ hits: [hit("ga4", "view_cart", 3), hit("ga4", "transaction", 4)] })).some((f) => f.check === "missing_event" && f.event === "add_to_cart"));
});

test("flags purchase values that are 0, not a number, a bad currency or empty items", () => {
  const findings = checkRun(plan, run({
    hits: [
      hit("ga4", "purchase", 4, { value: "0", currency: "eur", transaction_id: "T1" }),
      hit("meta", "Purchase", 4, { value: "1.234,50", currency: "EUR", order_id: "T1", contents: "[]" }),
    ],
  }));
  const checks = findings.map((f) => `${f.severity}:${f.check}:${f.platform}`);
  assert.ok(checks.includes("broken:purchase_value_invalid:ga4"));
  assert.ok(checks.includes("broken:purchase_value_invalid:meta"));
  assert.ok(checks.includes("broken:purchase_currency_invalid:ga4"));
  assert.ok(checks.includes("warning:purchase_items_empty:ga4"));
  assert.ok(checks.includes("warning:purchase_items_empty:meta"));
});

test("leaves a clean purchase alone", () => {
  const findings = checkRun(plan, run({
    hits: [
      hit("ga4", "purchase", 4, { value: "49.9", currency: "EUR", transaction_id: "T1", items: "id1~nmShirt" }),
      hit("meta", "Purchase", 4, { value: "49.90", currency: "EUR", order_id: "T1", content_ids: "[\"id1\"]" }),
    ],
  }));
  assert.ok(!findings.some((f) => f.check.startsWith("purchase_")));
});

test("flags GA4 and Meta disagreeing on the same order, in English and Turkish", () => {
  const hits = [
    hit("ga4", "purchase", 4, { value: "100", currency: "EUR", transaction_id: "T9", items: "x" }),
    hit("meta", "Purchase", 4, { value: "80", currency: "TRY", order_id: "T9" }),
  ];
  const en = checkRun(plan, run({ hits })).find((f) => f.check === "purchase_mismatch");
  assert.equal(en.severity, "warning");
  assert.match(en.detail, /value "100" in GA4 and "80" in Meta; currency "EUR" in GA4 and "TRY" in Meta/);
  const tr = checkRun(plan, run({ hits }), { lang: "tr" }).find((f) => f.check === "purchase_mismatch");
  assert.match(tr.detail, /para birimi GA4'te "EUR", Meta'da "TRY"/);
  // Different orders are not compared.
  const other = checkRun(plan, run({ hits: [hits[0], { ...hits[1], params: { ...hits[1].params, order_id: "T10" } }] }));
  assert.ok(!other.some((f) => f.check === "purchase_mismatch"));
});

test("GA4's automatic and enhanced measurement events are never unplanned", () => {
  const p = { events: [{ platform: "ga4", name: "purchase" }] };
  const builtin = ["page_view", "user_engagement", "scroll", "click", "view_search_results", "video_start", "file_download", "form_start", "form_submit"];
  const findings = checkRun(p, run({ hits: [...builtin.map((n) => hit("ga4", n, 1)), hit("ga4", "purchase", 4), hit("ga4", "newsletter_open", 2), hit("meta", "scroll", 2)] }));
  const unplanned = findings.find((f) => f.check === "unplanned_events");
  assert.ok(unplanned, "the site's own unplanned event is still listed");
  assert.match(unplanned.detail, /ga4:newsletter_open/);
  // Only GA4 sends these by itself: a Meta event of the same name is still unplanned.
  assert.match(unplanned.detail, /meta:scroll/);
  for (const n of builtin) assert.doesNotMatch(unplanned.detail, new RegExp(`ga4:${n}\\b`), n);
});

test("a planned enhanced measurement event that never fired names the stream setting that sends it", () => {
  const p = { events: [{ platform: "ga4", name: "scroll" }, { platform: "ga4", name: "file_download" }, { platform: "ga4", name: "page_view" }] };
  const findings = checkRun(p, run({ hits: [hit("meta", "PageView", 1)] }));
  const byEvent = Object.fromEntries(findings.filter((f) => f.check === "missing_event").map((f) => [f.event, f]));
  assert.equal(byEvent.scroll.severity, "broken");
  assert.match(byEvent.scroll.detail, /Enhanced measurement.*"Scrolls"/);
  assert.match(byEvent.file_download.detail, /"File downloads"/);
  // A missing page_view means the GA4 tag did not send at all, so it gets the plain text.
  assert.doesNotMatch(byEvent.page_view.detail, /Enhanced measurement/);
  const tr = checkRun(p, run({ hits: [] }), { lang: "tr" }).find((f) => f.event === "scroll");
  assert.match(tr.detail, /Geliştirilmiş ölçüm.*"Kaydırmalar"/);
});

test("planned GA4 automatic events are read from their flags and are never missing", () => {
  const p = { events: [{ platform: "ga4", name: "session_start" }, { platform: "ga4", name: "first_visit" }, { platform: "ga4", name: "user_engagement" }] };
  const flagged = checkRun(p, run({ hits: [hit("ga4", "page_view", 1, {}, { autoEvents: ["first_visit", "session_start"] })] }));
  assert.ok(!flagged.some((f) => f.check === "missing_event"));
  const auto = flagged.filter((f) => f.check === "ga4_automatic_event");
  assert.deepEqual(auto.map((f) => `${f.severity}:${f.event}`), ["info:user_engagement"]);
  const none = checkRun(p, run({ hits: [] }));
  assert.ok(!none.some((f) => f.check === "missing_event"));
  assert.equal(none.filter((f) => f.check === "ga4_automatic_event").length, 3);
});

test("the server-side finding names the ai tagging server when its responses say so", () => {
  const hit = { platform: "ga4", name: "page_view", delivery: "server", id: "G-1", params: {}, url: "https://sst.shop.example/g/collect?_p=1", step: 1 };
  const base = { journeyId: "j", viewport: "desktop", completed: true, steps: [{ index: 0, label: "start" }, { index: 1, label: "Home" }], consentStep: 1, dataLayerLog: [], hits: [hit] };
  const side = (network) => checkRun({ events: [] }, { ...base, network }).find((f) => f.check === "server_side").detail;
  assert.match(side([{ url: hit.url, serverSoftware: "ai-tagging-server" }]), /ai tagging server/);
  assert.doesNotMatch(side([{ url: hit.url }]), /ai tagging server/);
});

test("one event to two accounts is not a duplicate, and events sharing an event ID are not listed as clean", () => {
  const twoProperties = checkRun({ events: [] }, run({ hits: [hit("ga4", "page_view", 1, {}, { id: "G-AAA" }), hit("ga4", "page_view", 1, {}, { id: "G-BBB" })] }));
  assert.deepEqual(twoProperties.filter((f) => f.check === "duplicate"), []);
  const sameProperty = checkRun({ events: [] }, run({ hits: [hit("ga4", "page_view", 1, {}, { id: "G-AAA" }), hit("ga4", "page_view", 1, {}, { id: "G-AAA" })] }));
  assert.equal(sameProperty.filter((f) => f.check === "duplicate").length, 1);

  const metaPlan = { events: [{ platform: "meta", name: "AddToCart" }, { platform: "meta", name: "Purchase" }] };
  const reused = checkRun(metaPlan, run({ hits: [hit("meta", "AddToCart", 3, {}, { eventId: "e1" }), hit("meta", "Purchase", 4, {}, { eventId: "e1" })] }));
  assert.equal(reused.filter((f) => f.check === "event_id_reused").length, 1);
  assert.deepEqual(reused.filter((f) => f.check === "matches_plan"), []);
});

test("an image file name with an @ in it is not an email address", () => {
  const withImage = checkRun({ events: [] }, run({ hits: [hit("ga4", "view_item", 3, { image: "https://cdn.shop.com/img/logo@2x.png" })] }));
  assert.deepEqual(withImage.filter((f) => f.check === "pii"), []);
  const withEmail = checkRun({ events: [] }, run({ hits: [hit("ga4", "view_item", 3, { contact: "jane.doe@gmail.com" })] }));
  assert.equal(withEmail.filter((f) => f.check === "pii").length, 1);
});

const purchaseChecks = (hits, p = { events: [] }) => checkRun(p, run({ hits })).filter((f) => f.check.startsWith("purchase_")).map((f) => `${f.severity}:${f.check}:${f.platform}`);
const GA4_BUY = { value: "30", currency: "EUR", transaction_id: "T1", items: "x" };

test("a purchase with a value and no currency, or a GA4 one with no order ID, is flagged without a plan", () => {
  const { currency, ...noCurrency } = GA4_BUY;
  const { transaction_id, ...noId } = GA4_BUY;
  assert.deepEqual(purchaseChecks([hit("ga4", "purchase", 4, noCurrency)]), ["broken:purchase_currency_missing:ga4"]);
  assert.deepEqual(purchaseChecks([hit("meta", "Purchase", 4, { value: "30" })]), ["broken:purchase_currency_missing:meta"]);
  assert.deepEqual(purchaseChecks([hit("ga4", "purchase", 4, noId)]), ["warning:purchase_id_missing:ga4"]);
  assert.deepEqual(purchaseChecks([hit("ga4", "purchase", 4, { ...noId, order_id: "T1" })]), ["warning:purchase_id_missing:ga4"], "GA4 does not read order_id");
  // The plan's own check already reports a parameter it requires.
  const p = { events: [{ platform: "ga4", name: "purchase", required_params: ["currency", "transaction_id"] }] };
  assert.deepEqual(purchaseChecks([hit("ga4", "purchase", 4, { value: "30", items: "x" })], p), []);
});

test("a purchase value its items do not add up to is flagged unless the hit explains the difference", () => {
  const items = ["idA~nmShirt~pr10~qt2", "idB~nmHat~pr5~qt1"];
  const of = (params, its = items) => purchaseChecks([hit("ga4", "purchase", 4, { ...GA4_BUY, ...params }, { items: its })]);
  assert.deepEqual(of({ value: "25" }), []);
  assert.deepEqual(of({ value: "40" }), ["warning:purchase_total_mismatch:ga4"]);
  assert.deepEqual(of({ value: "32", shipping: "5", tax: "2" }), []);
  assert.deepEqual(of({ value: "20", coupon: "SAVE5" }), []);
  assert.deepEqual(of({ value: "20" }, ["idA~pr10~qt2~ds2.5", "idB~pr5~qt1"]), [], "an item discount explains it");
  assert.deepEqual(of({ value: "40" }, ["idA~pr10", "idB~nmHat"]), [], "an item with no price leaves no total");
});

test("the same order sent again at a later step is flagged unless both sends share an event ID", () => {
  const buy = (platform, name, step, extra) => hit(platform, name, step, GA4_BUY, { id: "1", ...extra });
  assert.deepEqual(purchaseChecks([buy("ga4", "purchase", 3), buy("ga4", "purchase", 4)]), ["info:purchase_repeated:ga4"]);
  assert.deepEqual(purchaseChecks([buy("meta", "Purchase", 3), buy("meta", "Purchase", 4)]), ["warning:purchase_repeated:meta"]);
  assert.deepEqual(purchaseChecks([buy("meta", "Purchase", 3, { eventId: "e" }), buy("meta", "Purchase", 4, { eventId: "e" })]), []);
  assert.deepEqual(purchaseChecks([buy("meta", "Purchase", 3), buy("meta", "Purchase", 4, { id: "2" })]), [], "two pixels get one send each");
});

test("GA4 event names that break Google's rules are flagged, and names in other alphabets are not", () => {
  const names = ["add to cart", "2nd_view", "ga_custom", "x".repeat(41), "satın_alma_başladı", "view_item", "session_start"];
  const bad = checkRun({ events: [] }, run({ hits: [...names.map((n) => hit("ga4", n, 1)), hit("meta", "Add To Cart", 1)] })).filter((f) => f.check === "ga4_event_name");
  assert.deepEqual(bad.map((f) => f.event), names.slice(0, 4));
});

test("GA4 parameters past the limits are reported once per event, and page fields once per run", () => {
  const long = { note: "n".repeat(101), page_location: `https://x/?${"q".repeat(1000)}` };
  const limits = (hits, lang) => checkRun({ events: [] }, run({ hits }), { lang }).filter((f) => f.check === "ga4_limits");
  const found = limits([hit("ga4", "a", 1, long), hit("ga4", "a", 2, long), hit("ga4", "b", 2, { page_location: long.page_location })]);
  assert.equal(found.length, 1);
  assert.match(found[0].detail, /"note" is 101 characters \(limit 100\); "page_location" is \d+ characters \(limit 1000\)/);
  const many = Object.fromEntries(Array.from({ length: 26 }, (_, i) => [`p${i}`, "1"]));
  assert.match(limits([hit("ga4", "a", 1, many)])[0].detail, /26 parameters/);
  assert.match(limits([hit("ga4", "a", 1, {}, { longUserProps: ["tier"] })], "tr")[0].detail, /"tier" kullanıcı özelliği çok uzun/);
  assert.deepEqual(limits([hit("ga4", "click", 1, { link_url: "u".repeat(200) }), hit("ga4", "a", 1, { note: "n".repeat(100) })]), []);
});

test("a request the site's security policy refused is a broken finding naming the directive and host", () => {
  const network = [{ step: 1, url: "https://connect.facebook.net/en_US/fbevents.js", provider: "meta", vendor: "Meta", status: "failed", csp: "script-src-elem", blocked: false }];
  const [f] = checkRun({ events: [] }, run({ network })).filter((x) => x.check === "hit_csp_blocked");
  assert.equal(f.severity, "broken");
  assert.match(f.detail, /script-src-elem directive does not allow connect\.facebook\.net/);
});

test("push_not_sent: a loss between the dataLayer and GA4 is a warning, a changed value is info", () => {
  const ecommerce = { value: 20, currency: "EUR", transaction_id: "T1", items: [{ item_id: "a" }, { item_id: "b" }] };
  const of = (params, items, pushes = [{ event: "purchase", ecommerce }], name = "purchase") => checkRun({ events: [] }, {
    journeyId: "j", viewport: "desktop", completed: true, steps: [{ index: 0, label: "s" }], consentStep: null,
    dataLayerLog: pushes.map((value, i) => ({ value, step: 0, t: 1000 + i })),
    hits: [{ platform: "ga4", id: "G-1", name, params, items, step: 0, t: 5000, url: "https://www.google-analytics.com/g/collect?v=2" }],
  }).filter((f) => f.check === "push_not_sent").map((f) => [f.severity, f.detail]);
  const full = { value: "20.00", currency: "EUR", transaction_id: "T1" };
  assert.deepEqual(of(full, ["ida", "idb"]), []);
  const [[severity, detail]] = of({ transaction_id: "T1" }, ["ida"]);
  assert.equal(severity, "warning");
  assert.match(detail, /value was "?20"? .*currency.*2 items and the hit 1/s);
  assert.equal(of({ ...full, value: "16.67" }, ["ida", "idb"])[0][0], "info");
  // Three adds in one batch: a hit that matches any of the pushes lost nothing.
  const add = (value) => ({ event: "add_to_cart", ecommerce: { value, currency: "EUR", items: [{}] } });
  assert.deepEqual(of({ value: "1", currency: "EUR" }, ["a"], [add(1), add(2), add(3)], "add_to_cart"), []);
  // No such push, an older Universal Analytics push, a gtag() call.
  assert.deepEqual(of({}, [], [{ event: "other", ecommerce }]), []);
  assert.deepEqual(of({}, [], [{ event: "purchase", ecommerce: { purchase: { actionField: { revenue: 20 } } } }]), []);
  assert.equal(of({ currency: "EUR" }, [], [["event", "purchase", { value: 20, currency: "EUR" }]]).length, 1);
});

test("route changes: a page_view that is missing, or that still names the page before", () => {
  const page = (name) => `https://shop.test/${name}`;
  const step = (index, action, name, t) => ({ index, label: name || "home", action, url: page(name), title: `T ${name}`, t });
  const view = (name, t, title = `T ${name}`) => ({ platform: "ga4", name: "page_view", params: { page_location: page(name), page_title: title }, step: 0, t, url: "https://www.google-analytics.com/g/collect?v=2" });
  const of = (steps, hits, endedAt = 20000) => checkRun({ events: [] }, { journeyId: "j", viewport: "desktop", completed: true, consentStep: null, dataLayerLog: [], steps, hits, endedAt })
    .filter((f) => f.check.startsWith("spa_")).map((f) => f.check);
  const steps = [step(0, "navigate", "", 0), step(1, "route", "a", 5000), step(2, "route", "b", 10000)];
  assert.deepEqual(of(steps, [view("", 100), view("a", 5100), view("b", 10100)]), []);
  assert.deepEqual(of(steps, [view("", 100), view("a", 5100)]), ["spa_page_view_missing"]);
  assert.deepEqual(of(steps, [view("", 100), view("a", 5100), view("a", 10100)]), ["spa_page_view_stale"], "the old address");
  assert.deepEqual(of(steps, [view("", 100), view("a", 5100), view("b", 10100, "T a")]), ["spa_page_view_stale"], "the old title");
  assert.deepEqual(of(steps, [view("", 100), view("a", 10050), view("b", 10100)]), [], "a view GA4 held back");
  assert.deepEqual(of(steps, [view("", 100), view("a", 5100)], 11000), [], "stopped before it could send");
  assert.deepEqual(of(steps, []), [], "a site without page_view is not judged");
  assert.deepEqual(of([step(0, "navigate", "", 0), step(1, "route", "home", 300)], [view("", 100)]), [], "the app tidying its address");
});
