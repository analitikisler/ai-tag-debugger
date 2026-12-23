// User data sent for ad matching is redacted before it is stored or shown, and plain values are still reported.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { AuditSession, MAX_TOTAL_BODIES } from "../src/browser.js";
import { checkRun } from "../src/checks.js";
import { renderMarkdown } from "../src/report.js";
import { resolveProviders } from "../src/parsers.js";
import { isOwnAddress, redactBody, redactParams, redactPush, redactUrl } from "../src/redact.js";

const HASH = "a".repeat(64);

test("emails, phones and user ids are replaced with a marker that keeps the length and whether they look hashed", () => {
  const meta = redactUrl(`https://www.facebook.com/tr/?id=1&ev=Purchase&ud[em]=me%40x.com&ud[ph]=${HASH}&cd[value]=5`);
  assert.doesNotMatch(meta.url, /me%40x\.com|aaaa/);
  assert.match(decodeURIComponent(meta.url), /ud\[em\]=\[redacted:\+8\+chars,\+plain\]/);
  assert.match(decodeURIComponent(meta.url), /cd\[value\]=5/);
  assert.deepEqual(meta.plain, ["ud[em]"]);
  const ga4 = redactBody(`en=purchase&em=tv.1~em.${HASH}&uid=u-123\nen=x&ep.email=me@x.com`);
  assert.doesNotMatch(ga4.text, /me@x|u-123|aaaa/);
  // GA4's uid is the site's own pseudonymous ID, sent as it is by design: masked, but not unhashed personal data.
  assert.deepEqual(ga4.plain, ["ep.email"]);
  assert.ok(ga4.fields.includes("uid"));
  assert.deepEqual(redactBody("en=login&uid=jane%40mail.example").plain, ["uid"], "an email in uid is personal data");
  assert.deepEqual(redactBody("en=login&uid=%2B905551234567").plain, ["uid"], "so is a phone number");
  const tiktok = redactBody(JSON.stringify({ event: "Purchase", context: { user: { email: "me@x.com", phone_number: HASH, ttp: "keep" } }, properties: { value: 5 } }));
  assert.deepEqual(JSON.parse(tiktok.text).context.user, { email: "[redacted: 8 chars, plain]", phone_number: "[redacted: 64 chars, looks hashed]", ttp: "keep" });
  // A body cut at the size limit is not valid JSON, and is still redacted.
  const cut = redactBody('{"event":"Purchase","context":{"user":{"email":"me@x.com","exte');
  assert.doesNotMatch(cut.text, /me@x/);
});

test("user data in a multipart body and in Pinterest's pd parameter is redacted", () => {
  const body = '------X\r\nContent-Disposition: form-data; name="ev"\r\n\r\nPurchase\r\n------X\r\nContent-Disposition: form-data; name="ud[em]"\r\n\r\nme@x.com\r\n------X--\r\n';
  for (const text of [body, body.slice(0, body.indexOf(".com"))]) {
    const meta = redactBody(text);
    assert.doesNotMatch(decodeURIComponent(meta.text), /me@x/);
    assert.match(meta.text, /ev=Purchase/);
    assert.deepEqual(meta.plain, ["ud[em]"]);
  }
  const pd = encodeURIComponent('{"em":"me@x.com","np":"gtm"}');
  const pin = redactUrl(`https://ct.pinterest.com/v3/?event=checkout&pd=${pd}`);
  assert.doesNotMatch(decodeURIComponent(pin.url), /me@x/);
  assert.match(decodeURIComponent(pin.url), /"np":"gtm"/);
  assert.deepEqual(pin.plain, ["pd.em"]);
  assert.doesNotMatch(decodeURIComponent(redactBody(`event=checkout&pd=${encodeURIComponent('{"em":"me@x.co')}`).text), /me@x/);
});

test("newer Meta fields, email-like values under any name, and bodies cut inside a value are redacted", () => {
  assert.doesNotMatch(redactUrl("https://www.facebook.com/tr/?id=1&udff[em]=a@b.c&udff[ph]=905551112233").url, /a%40b|a@b|905551112233/);
  assert.match(redactParams({ customer_email: "me@x.com" }).customer_email, /^\[redacted/);
  assert.doesNotMatch(redactBody("en=x&up.user_email=me%40x.com").text, /me%40x|me@x/);
  const cut = redactBody('{"context":{"user":{"phone_number":905551112233,"x":1,"email":"plain@exampl');
  assert.doesNotMatch(cut.text, /905551112233|plain@/);
  assert.match(cut.text, /"x":1/);
});

test("user data in dataLayer pushes is redacted, page data with similar names is kept, and plain values raise a risk", () => {
  const push = redactPush({ event: "purchase", user_data: { email: "me@x.com", phone_number: "+905551112233", address: { city: "Istanbul" } }, page: { city: "Ankara" } });
  assert.doesNotMatch(JSON.stringify(push.value), /me@x|905551112233|Istanbul/);
  assert.equal(push.value.page.city, "Ankara");
  const gtag = redactPush(["set", "user_data", { email: "me@x.com", address: { first_name: "Ada" } }]);
  assert.doesNotMatch(JSON.stringify(gtag.value), /me@x|Ada/);
  const run = { journeyId: "j", viewport: "desktop", completed: true, hits: [], steps: [{ index: 0, label: "start" }, { index: 1, label: "Buy" }], consentStep: null,
    dataLayerLog: [{ value: push.value, userData: { fields: push.fields, plain: push.plain }, step: 1 }] };
  assert.match(checkRun({ events: [] }, run).find((f) => f.check === "pii_datalayer").detail, /user_data\.email/);
});

test("planned events for unselected providers are listed in an info line, platforms ignore case, and plan providers are added by default", () => {
  const plan = { events: [{ platform: "GA4", name: "purchase" }, { platform: "pinterest", name: "checkout" }] };
  const run = { journeyId: "j", viewport: "desktop", completed: true, hits: [{ platform: "ga4", name: "purchase", params: {}, step: 1, url: "https://x/g/collect" }], steps: [{ index: 0, label: "start" }, { index: 1, label: "Buy" }], consentStep: null, dataLayerLog: [], providers: ["ga4"] };
  const findings = checkRun(plan, run);
  assert.ok(!findings.some((f) => f.check === "missing_event"), "GA4 in capitals matches ga4 hits");
  // Named the way a person reads it, "Pinterest checkout", not the internal "pinterest:checkout" key.
  assert.match(findings.find((f) => f.check === "planned_out_of_scope").detail, /1 planned event was not checked.*Pinterest checkout/);
  assert.deepEqual(resolveProviders(undefined, plan), ["ga4", "google_ads", "meta", "tiktok", "pinterest"]);
  assert.deepEqual(resolveProviders(["meta"], plan), ["meta"]);
});

test("unhashed user data is still reported as a personal data risk after redaction", () => {
  const run = { journeyId: "j", viewport: "desktop", completed: true, steps: [{ index: 0, label: "start" }, { index: 1, label: "Buy" }], consentStep: 1, dataLayerLog: [],
    hits: [{ platform: "meta", name: "Purchase", params: {}, step: 1, url: "https://www.facebook.com/tr/?ud%5Bem%5D=%5Bredacted%5D", userData: { fields: ["ud[em]"], plain: ["ud[em]"] } }] };
  assert.match(checkRun({ events: [] }, run).find((f) => f.check === "pii").detail, /without hashing it \(ud\[em\]\)/);
});

test("the Markdown report escapes the title and journey id", () => {
  const md = renderMarkdown({ title: "<b>x</b>", generatedAt: "now", findings: [], explained: null, lang: "en", runs: [{ journeyId: "<i>j</i>", viewport: "desktop", completed: true, note: "", steps: [], hits: [], startedAt: 0 }] });
  assert.doesNotMatch(md, /<b>|<i>/);
});

const big = "x".repeat(30 * 1024);
const PAGE = `<!doctype html><script>
  window.dataLayer = window.dataLayer || [];
  dataLayer.push({ event: "purchase", user_data: { email: "me@x.com" } });
  fetch("https://www.facebook.com/tr/?id=1&ev=Purchase&ud[em]=me%40x.com", { mode: "no-cors" });
  navigator.sendBeacon("https://region1.google-analytics.com/g/collect?v=2&tid=G-1", "en=purchase&em=me%40x.com&ep.big=${big}");
  for (let i = 0; i < ${Math.ceil(MAX_TOTAL_BODIES / (30 * 1024)) + 5}; i++) fetch("https://region1.google-analytics.com/g/collect?v=2&tid=G-1", { method: "POST", mode: "no-cors", body: "en=scroll&ep.big=${big}" });
</script>`;
let server;
let url;
before(async () => {
  server = createServer((req, res) => res.writeHead(200, { "content-type": "text/html" }).end(PAGE));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  url = `http://127.0.0.1:${server.address().port}/`;
});
after(() => server.close());

test("the browser stores requests redacted, within a total body budget, and flags plain user data on the hit", async () => {
  const session = new AuditSession({ viewport: "desktop", site: url, providers: ["ga4", "meta"] });
  await session.start();
  try {
    await session.act({ action: "goto", url });
    await session.page.waitForTimeout(1500);
    const stored = JSON.stringify({ hits: session.hits, network: session.network, dataLayer: session.dataLayerLog });
    assert.ok(session.dataLayerLog.some((e) => e.userData?.plain.includes("user_data.email")));
    assert.doesNotMatch(stored, /me(@|%40)x\.com/);
    assert.ok(session.hits.find((h) => h.platform === "meta").userData.plain.includes("ud[em]"));
    assert.ok(session.hits.find((h) => h.name === "purchase").userData.plain.includes("em"));
    const bodies = session.network.filter((c) => c.postData).reduce((n, c) => n + c.postData.length, 0);
    assert.ok(bodies <= MAX_TOTAL_BODIES + 4096, `stored ${bodies} bytes of bodies`);
    assert.ok(session.network.some((c) => c.bodyDropped));
    assert.notEqual(session.bodyBudgetStep, null);
  } finally {
    await session.close();
  }
});

test("the browser reads a Meta event posted as a form or a FormData beacon, and a posted Pinterest event, and stores them redacted", async () => {
  const session = new AuditSession({ viewport: "desktop", site: url, providers: ["meta", "pinterest"] });
  await session.start();
  try {
    await session.act({ action: "goto", url });
    await session.page.evaluate(() => {
      const event = (ev) => ({ id: "1", ev, "cd[value]": "10", "ud[em]": "buyer@mail.example" });
      const form = new FormData();
      for (const [k, v] of Object.entries(event("BeaconPurchase"))) form.append(k, v);
      navigator.sendBeacon("https://www.facebook.com/tr/", form);
      fetch("https://www.facebook.com/tr/", { method: "POST", mode: "no-cors", body: new URLSearchParams(event("FormPurchase")) }).catch(() => {});
      fetch("https://ct.pinterest.com/v3/", { method: "POST", mode: "no-cors", body: new URLSearchParams({ event: "checkout", tid: "2", ed: '{"value":19.9}', pd: '{"em":"buyer@mail.example"}' }) }).catch(() => {});
    });
    await session.page.waitForTimeout(1000);
    const sent = Object.fromEntries(session.hits.map((h) => [h.name, h]));
    for (const [name, value, field] of [["BeaconPurchase", "10", "ud[em]"], ["FormPurchase", "10", "ud[em]"], ["checkout", "19.9", "pd.em"]]) {
      assert.equal(sent[name]?.params.value, value, name);
      assert.deepEqual(sent[name].userData, { fields: [field], plain: [field] });
      assert.ok(session.network.some((c) => c.postData?.includes(name)), `${name}: the body is kept for the report`);
    }
    assert.doesNotMatch(JSON.stringify({ hits: session.hits, network: session.network }), /buyer(@|%40)/);
  } finally {
    await session.close();
  }
});

test("the site's own email addresses, like a mailto link GTM reports on a click, are not visitor data", () => {
  const click = { event: "gtm.linkClick", "gtm.elementUrl": "mailto:hello@analitikisler.com", "gtm.elementText": "hello@analitikisler.com" };
  const own = redactPush(click, undefined, "www.analitikisler.com");
  assert.deepEqual(own.value, click);
  assert.deepEqual(own.plain, []);
  // On another site the same push is still redacted, and named user data fields always are.
  assert.deepEqual(redactPush(click, undefined, "shop.example.com").plain, ["gtm.elementUrl", "gtm.elementText"]);
  assert.deepEqual(redactPush({ user_data: { email: "hello@analitikisler.com" } }, undefined, "analitikisler.com").plain, ["user_data.email"]);
  assert.match(redactParams({ ep_contact: "me@gmail.com" }, undefined, "analitikisler.com").ep_contact, /^\[redacted/);
  // A shared second level (com.tr, co.uk) is not one site.
  assert.ok(isOwnAddress("info@shop.com.tr", "www.shop.com.tr"));
  assert.ok(!isOwnAddress("me@other.com.tr", "www.shop.com.tr"));
  assert.ok(!isOwnAddress("me@co.uk", "shop.co.uk"));
  assert.ok(!isOwnAddress("me@x.com", null));
  // Tenants of a shared host are different owners; a short ccTLD brand is one site.
  assert.ok(!isOwnAddress("owner@other.myshopify.com", "shop.myshopify.com"));
  assert.ok(isOwnAddress("hello@shop.myshopify.com", "www.shop.myshopify.com"));
  assert.ok(isOwnAddress("hello@abc.de", "www.abc.de"));
  // Outside a link, an own-domain address may be a visitor's (staff, B2B), so it still counts.
  assert.match(redactParams({ "ep.customer": "staff@analitikisler.com" }, undefined, "analitikisler.com")["ep.customer"], /^\[redacted/);
  assert.equal(redactParams({ "ep.link_url": "hello@analitikisler.com" }, undefined, "analitikisler.com")["ep.link_url"], "hello@analitikisler.com");
  assert.deepEqual(redactPush({ event: "lead", "form.email_field": "staff@analitikisler.com" }, undefined, "analitikisler.com").plain, ["form.email_field"]);

  const hit = { platform: "ga4", name: "contact_click", step: 1, url: "https://www.google-analytics.com/g/collect?en=contact_click", params: { link_url: "mailto:hello@analitikisler.com", page_location: "https://analitikisler.com/" } };
  const run = { journeyId: "j", viewport: "desktop", completed: true, hits: [hit], steps: [{ index: 0, label: "start" }, { index: 1, label: "Contact" }], consentStep: null,
    dataLayerLog: [{ value: own.value, userData: undefined, step: 1 }] };
  assert.ok(!checkRun({ events: [] }, run).some((f) => f.check.startsWith("pii")));
  hit.params.link_url = "mailto:visitor@gmail.com";
  assert.ok(checkRun({ events: [] }, run).some((f) => f.check === "pii"));
  hit.params = { customer: "staff@analitikisler.com", page_location: "https://analitikisler.com/" };
  assert.ok(checkRun({ events: [] }, run).some((f) => f.check === "pii"), "an own-domain address outside a link still counts");
});

test("user data inside a JSON parameter and in CRLF-joined body lines is redacted", () => {
  const hash = "a".repeat(64);
  const pinterest = redactUrl(`https://ct.pinterest.com/v3/?event=checkout&pd=${encodeURIComponent(JSON.stringify({ em: hash }))}&ed=${encodeURIComponent('{"value":10}')}`);
  assert.deepEqual(pinterest.fields, ["pd.em"]);
  assert.ok(!pinterest.url.includes(hash));
  // A JSON parameter with no user data comes back exactly as sent.
  assert.ok(pinterest.url.includes(`ed=${encodeURIComponent('{"value":10}')}`));
  const body = redactBody("en=purchase&em=jane%40gmail.com&cu=EUR\r\nen=scroll");
  assert.ok(!body.text.includes("jane"));
  assert.match(body.text, /&cu=EUR\r\nen=scroll$/);
});

test("user data in a multipart form body is redacted field by field", () => {
  const part = (name, value) => `------b\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`;
  const body = redactBody(`${part("ev", "Purchase")}${part("ud[em]", "a".repeat(64))}${part("cd[contact]", "jane@gmail.com")}------b--\r\n`);
  assert.deepEqual(body.fields, ["ud[em]", "cd[contact]"]);
  assert.ok(!body.text.includes("a".repeat(64)) && !body.text.includes("jane@"));
  // A multipart body is kept as form-encoded text, which every reader of a saved body already understands.
  assert.equal(new URLSearchParams(body.text).get("ev"), "Purchase");
});

test("JSON cut at the size limit still loses emails in arrays and everything under a user data object", () => {
  const cut = '{"event":"x","emails":["me@x.com","other@y.co"],"user_data":{"sha256_first_name":"abc","zip":"34000"},"properties":{"value":10,"note":"unfinished';
  const body = redactBody(cut);
  assert.deepEqual(body.fields, ["user_data.sha256_first_name", "user_data.zip", "(value)", "(value)"]);
  for (const kept of ["me@x.com", "other@y.co", '"abc"', "34000"]) assert.ok(!body.text.includes(kept), kept);
  assert.match(body.text, /"value":10/);
});

test("a GA4 event parameter named like page data is redacted but not reported as plain user data", () => {
  const found = { fields: [], plain: [] };
  const out = redactParams({ "ep.country": "TR", "ep.email": "jane@gmail.com" }, found);
  assert.match(out["ep.country"], /^\[redacted/);
  assert.deepEqual(found, { fields: ["ep.country", "ep.email"], plain: ["ep.email"] });
});
