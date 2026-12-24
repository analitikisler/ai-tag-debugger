// Reddit, Taboola, Outbrain and Yandex Metrica: their requests as hits, and what is not one.
import test from "node:test";
import assert from "node:assert/strict";
import { isCollectionEndpoint, parseTrackingRequest, providerOf } from "../src/parsers.js";
import { redactBody, redactUrl } from "../src/redact.js";
import { canonicalEvent, hasParam } from "../src/checks.js";

const parse = (url, body = null) => parseTrackingRequest(url, body);
const brief = (hits) => hits.map(({ platform, name, id, params }) => ({ platform, name, id, params }));

test("Reddit: standard and custom events, without the fields the pixel sends empty", () => {
  const base = "https://alb.reddit.com/rp.gif?ts=1&id=t2_abc";
  assert.deepEqual(brief(parse(`${base}&event=PageVisit&m.itemCount=&m.value=&m.currency=&m.transactionId=&m.customEventName=`)), [{ platform: "reddit", name: "PageVisit", id: "t2_abc", params: {} }]);
  const [buy] = parse(`${base}&event=Purchase&m.value=1999&m.valueDecimal=19.99&m.currency=EUR&m.transactionId=T1&m.conversionId=c1`);
  assert.deepEqual(buy.params, { value: "19.99", currency: "EUR", transaction_id: "T1", event_id: "c1" });
  assert.equal(buy.eventId, "c1");
  assert.equal(parse(`${base}&event=Custom&m.customEventName=Quiz`)[0].name, "Quiz");
  assert.equal(parse("https://www.reddit.com/r/analytics"), null);
  assert.equal(providerOf("https://www.reddit.com/r/analytics"), null, "a link to Reddit is no pixel");
});

test("Taboola and Outbrain: event name, account and order values", () => {
  assert.deepEqual(brief(parse("https://trc.taboola.com/123456/log/3/unip?en=make_purchase&revenue=20&currency=TRY&orderid=T1")), [{ platform: "taboola", name: "make_purchase", id: "123456", params: { value: "20", currency: "TRY", transaction_id: "T1" } }]);
  assert.equal(parse("https://trc.taboola.com/shop/trc/3/json?x=1"), null, "a content widget is not a pixel event");
  assert.deepEqual(brief(parse("https://tr.outbrain.com/unifiedPixel?marketerId=00ab&name=Purchase&orderValue=4.99&orderId=T1&currency=GBP&dl=https%3A%2F%2Fshop.test%2F")), [{ platform: "outbrain", name: "Purchase", id: "00ab", params: { value: "4.99", currency: "GBP", transaction_id: "T1", page_location: "https://shop.test/" } }]);
});

test("Amazon Ads: the requests amzn.js makes, in each region", () => {
  const pid = "11111111-2222-4333-8444-555555555555";
  const [buy] = parse(`https://aax-eu.amazon-adsystem.com/s/iu3?pid=${pid}&event=Off-AmazonPurchases&value=12.5&currencyCode=EUR&unitsSold=2&clientDedupeId=T-1&brand=x&ts=1798127830375&eventId=T-1&eventSource=amzn.js&uuid=d4af9bd4&asioo=0`);
  assert.deepEqual(brief([buy]), [{ platform: "amazon_ads", name: "Off-AmazonPurchases", id: pid, params: { value: "12.5", currency: "EUR", quantity: "2", event_id: "T-1" } }]);
  assert.equal(buy.eventId, "T-1");
  assert.equal(canonicalEvent(buy.name), "purchase");
  assert.equal(parse(`https://s.amazon-adsystem.com/iu3?pid=${pid}&event=PageView`)[0].name, "PageView");
  assert.equal(parse("https://s.amazon-adsystem.com/iu3?d=forester-did"), null, "a request with no tag event is no hit");
  assert.equal(parse("https://c.amazon-adsystem.com/aat/amzn.js"), null);
});

test("Yandex Metrica: page views, goals and ecommerce; other calls are answered but are no hits", () => {
  const watch = (params) => `https://mc.yandex.ru/watch/555/1?${new URLSearchParams(params)}`;
  const page = "https://shop.test/thanks";
  assert.deepEqual(brief(parse(watch({ "page-url": page, "browser-info": "pv:1:vf:abc" }))), [{ platform: "yandex_metrica", name: "pageview", id: "555", params: { page_location: page } }]);
  assert.equal(parse(watch({ "page-url": "goal://shop.test/sign%20up", "browser-info": "ar:1" }))[0].name, "sign up");
  const info = JSON.stringify({ __ym: { ecommerce: [{ currencyCode: "TRY", purchase: { actionField: { id: "T1", revenue: 50 }, products: [{ id: "a" }] } }] } });
  const want = { value: "50", currency: "TRY", transaction_id: "T1", items: '[{"id":"a"}]', page_location: page };
  const [get] = parse(watch({ "page-url": page, "browser-info": "pa:1", "site-info": info }));
  assert.equal(get.name, "purchase");
  assert.deepEqual(get.params, want);
  const [post] = parse(watch({ "page-url": page, "browser-info": "pa:1" }), `site-info=${encodeURIComponent(info)}`);
  assert.deepEqual(post.params, want, "a long order goes in the body");
  const params = watch({ "page-url": page, "browser-info": "pa:1", "site-info": '{"level":3}' });
  assert.equal(parse(params), null);
  for (const url of [params, "https://mc.yandex.com/webvisor/555?wv-part=1"]) assert.ok(isCollectionEndpoint(url), url);
  assert.ok(!isCollectionEndpoint("https://mc.yandex.ru/metrika/tag.js"), "the tag itself loads");
  for (const bad of ["null", "[]", "{", '{"__ym":{"ecommerce":[null,1,{"purchase":1}]}}']) assert.equal(parse(watch({ "page-url": page, "site-info": bad })), null, bad);
});

test("Yandex Metrica: the site's user ID inside browser-info is redacted", () => {
  const url = `https://mc.yandex.ru/watch/555?${new URLSearchParams({ "browser-info": "pv:1:uid:customer77:z:180" })}`;
  const out = redactUrl(url);
  assert.ok(!out.url.includes("customer77"));
  assert.match(new URL(out.url).searchParams.get("browser-info"), /^pv:1:uid:\[redacted.*:z:180$/);
  assert.equal(parse(out.url)[0].name, "pageview");
});

test("Segment: each call is a hit, with the write key, properties and the profile as user data", () => {
  const context = { page: { url: "https://shop.test/thanks" } };
  const [buy] = parse("https://api.segment.io/v1/t", JSON.stringify({ event: "Order Completed", type: "track", writeKey: "wk1", userId: "u1", properties: { order_id: "T1", revenue: 20, currency: "TRY", products: [{ product_id: "a" }] }, context }));
  assert.deepEqual(brief([buy]), [{ platform: "segment", name: "Order Completed", id: "wk1", params: { order_id: "T1", revenue: "20", currency: "TRY", products: '[{"product_id":"a"}]', page_location: "https://shop.test/thanks" } }]);
  assert.equal(canonicalEvent(buy.name), "purchase");
  assert.equal(hasParam(buy, "transaction_id") && hasParam(buy, "value") && hasParam(buy, "items"), true);
  assert.deepEqual(buy.userFields, { user_id: "u1" });
  assert.deepEqual(parse("https://api.segment.io/v1/i", JSON.stringify({ type: "identify", traits: { email: "a@b.example", plan: "pro" } }))[0].userFields, { email: "a@b.example" });
  assert.deepEqual(parse("https://events.eu1.segmentapis.com/v1/batch", JSON.stringify({ writeKey: "wk1", batch: [{ type: "page" }, { type: "track", event: "A" }] })).map((h) => `${h.id} ${h.name}`), ["wk1 page", "wk1 A"]);
  assert.equal(parse("https://cdn.segment.com/v1/projects/wk1/settings"), null);
});

test("Amplitude: a batch is one hit per event, also when it was cut at the size limit", () => {
  const url = "https://api2.amplitude.com/2/httpapi";
  const event = (type, props = {}) => ({ user_id: "u1", event_type: type, event_properties: props });
  const body = JSON.stringify({ api_key: "k1", events: [event("Sign Up", { plan: "a } \" b" }), { event_type: "$identify", user_properties: { $set: { email: "a@b.example" } } }, event("Last", { x: "long" })] });
  const hits = parse(url, body);
  assert.deepEqual(hits.map((h) => `${h.id} ${h.name}`), ["k1 Sign Up", "k1 $identify", "k1 Last"]);
  assert.deepEqual(hits[0].params, { plan: "a } \" b" });
  assert.deepEqual(hits[1].userFields, { email: "a@b.example" });
  assert.deepEqual(parse(url, body.slice(0, -20)).map((h) => h.name), ["Sign Up", "$identify"]);
  assert.equal(parse("https://sr-client-cfg.amplitude.com/config/k1"), null);
});

test("Mixpanel: events and profile updates, as JSON, base64 or a list, without the SDK's own fields", () => {
  const event = { event: "Purchase", properties: { $os: "Windows", $current_url: "https://shop.test/", mp_lib: "web", time: 1, distinct_id: "u1", $user_id: "u1", value: 20, currency: "TRY", token: "tok1" } };
  const want = [{ platform: "mixpanel", name: "Purchase", id: "tok1", params: { value: "20", currency: "TRY", page_location: "https://shop.test/" } }];
  const url = "https://api-js.mixpanel.com/track/?verbose=1&ip=1&_=1";
  for (const data of [JSON.stringify([event]), JSON.stringify(event), btoa(JSON.stringify(event))]) assert.deepEqual(brief(parse(url, new URLSearchParams({ data }).toString())), want);
  const [set] = parse("https://api-eu.mixpanel.com/engage/", new URLSearchParams({ data: JSON.stringify([{ $set: { $email: "a@b.example", plan: "pro" }, $token: "tok1", $distinct_id: "u1" }]) }).toString());
  assert.deepEqual([set.name, set.id, set.userFields], ["engage $set", "tok1", { $email: "a@b.example" }]);
});

test("user data in these requests is redacted, also inside base64", () => {
  const profile = { $set: { $email: "a@b.example", $name: "Ada L" }, $user_id: "u-77" };
  for (const data of [JSON.stringify(profile), btoa(JSON.stringify(profile))]) {
    const text = decodeURIComponent(redactBody(new URLSearchParams({ data }).toString()).text);
    assert.ok(!/a@b\.example|Ada|u-77/.test(text) && !text.includes(btoa("Ada L")), text);
    assert.match(text, /redacted/);
  }
  const plain = `data=${encodeURIComponent(btoa('{"event":"A","n":1}'))}`;
  assert.equal(redactBody(plain).text, plain, "data that holds none stays as sent");
  assert.ok(!/u-77|Ada/.test(redactBody(JSON.stringify({ userId: "u-77", traits: { firstName: "Ada" } })).text));
});
