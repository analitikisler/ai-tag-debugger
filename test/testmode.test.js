import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { isCollectionEndpoint } from "../src/parsers.js";
import { redactParams } from "../src/redact.js";
import { checkRun } from "../src/checks.js";
import { messages } from "../src/i18n.js";
import { copyCore } from "../scripts/extension.js";
import { COLLECTION_PATTERNS, GA4_PATTERN, isLocalAnswer, rulesFor } from "../extension/lib/testmode.js";

await copyCore(); // extension/lib imports the shared modules from extension/core/
const { buildRun } = await import("../extension/lib/run.js");
const { ticketText } = await import("../extension/lib/ticket.js");

const COLLECTED = `https://region1.google-analytics.com/g/collect?v=2&tid=G-X&en=purchase
https://www.google-analytics.com/g/collect?v=2&tid=G-X&cid=1
https://sgtm.example.com/g/collect?v=2&tid=G-X&en=page_view
https://shop.example.com/metrics/g/collect?v=2&tid=G-X&en=page_view
http://localhost:4321/g/collect?v=2&tid=G-X&en=page_view
https://www.google.com/g/collect?v=2&tid=G-X
https://stats.g.doubleclick.net/g/collect?v=2&tid=G-X
https://www.shop.co.uk/fR7vNz2w/ag/g/c?v=2&tid=G-8MZ&gtm=45g
https://www.shop.co.uk/fR7vNz2w/as/p/c/1044474867/?random=1&cv=11&label=abc
https://www.shop.co.uk/fR7vNz2w/gs/ccm/collect?tid=G-1
https://www.google.com/ccm/collect?en=page_view
https://www.example.com/g/s/collect
https://www.googleadservices.com/pagead/conversion/123/?label=a
https://www.google.com/pagead/1p-conversion/123/?label=a
https://www.google.com.tr/pagead/1p-user-list/123/?x=1
https://googleads.g.doubleclick.net/pagead/viewthroughconversion/123/?x=1
https://www.google.com.tr/ads/ga-audiences?v=1
https://www.google.com/rmkt/collect/123/
https://www.google.com/measurement/conversion?x=1
https://www.merchant-center-analytics.goog/mc/collect?v=2
https://td.doubleclick.net/td/rul/123?x=1
https://www.facebook.com/tr/?id=1&ev=PageView
https://www.facebook.com/tr?id=1&ev=PageView
https://www.facebook.com/tr/
https://www.facebook.com/privacy_sandbox/pixel/register/trigger/?id=1
https://analytics.tiktok.com/api/v2/pixel
https://analytics.tiktok.com/api/v2/pixel/act
https://t.co/i/adsct?txn_id=1
https://analytics.twitter.com/1/i/adsct?txn_id=1
https://ct.pinterest.com/v3/?event=checkout&tid=1
https://ct.pinterest.com/user/?tid=1
https://tr.snapchat.com/p
https://tr.snapchat.com/cm/i
https://a.klaviyo.com/client/events/?company_id=A
https://px.ads.linkedin.com/collect/?pid=1&fmt=js
https://px.ads.linkedin.com/wa/
https://bat.bing.com/action/0?ti=1&evt=pageLoad
https://sslwidget.criteo.com/event?a=1&p0=e%3Dvh
https://sslwidget.criteo.com/m/event?a=1&p0=e%3Dvh
https://metrics.example.com/b/ss/suite/1/JS-2.22/s1?AQB=1&pageName=Home
https://example.matomo.cloud/matomo.php?idsite=1&rec=1&action_name=Home
https://example.com/stats/piwik.php?idsite=1&rec=1&action_name=Home
https://example.piwik.pro/ppms.php?idsite=1&rec=1&action_name=Home
https://a.clarity.ms/collect
https://in.hotjar.com/api/v2/client/sites/123/visit-data
https://alb.reddit.com/rp.gif?ts=1&id=t2_1&event=PageVisit
https://trc.taboola.com/123/log/3/unip?en=page_view
https://trc-events.taboola.com/123/log/3/unip?x=1&en=purchase
https://s.amazon-adsystem.com/iu3?pid=1&event=PageView
https://aax-eu.amazon-adsystem.com/s/iu3?pid=1&event=PageView&ts=1
https://tk.amazon-adsystem.com/envelope
https://api.segment.io/v1/t
https://events.eu1.segmentapis.com/v1/batch
https://api2.amplitude.com/2/httpapi
https://api.eu.amplitude.com/2/httpapi
https://api-js.mixpanel.com/track/?verbose=1
https://api-eu.mixpanel.com/engage/?ip=1
https://api-js.mixpanel.com/record/?a=1
https://tr.outbrain.com/unifiedPixel?marketerId=1&name=PAGE_VIEW
https://mc.yandex.ru/watch/123?page-url=a
https://mc.yandex.com/watch/123/1?page-url=a
https://mc.webvisor.org/webvisor/123?x=1
https://mc.yandex.com.tr/clmap/123`.split("\n");

// Pages and the tags' own scripts have to load, or nothing runs.
const LEFT_ALONE = `https://www.example.com/
https://www.example.com/collect
https://www.example.com/track?u=https://www.facebook.com/tr/
https://www.googletagmanager.com/gtm.js?id=GTM-X
https://www.googletagmanager.com/gtag/js?id=G-X
https://www.shop.co.uk/catalog/g/c?v=2&tid=123
https://www.example.com/g/collection
https://www.shop.co.uk/as/p/c/123/
https://connect.facebook.net/en_US/fbevents.js
https://www.facebook.com/trending
https://analytics.tiktok.com/i18n/pixel/events.js?sdkid=1
https://static.ads-twitter.com/uwt.js
https://s.pinimg.com/ct/core.js
https://bat.bing.com/bat.js
https://static.criteo.net/js/ld/ld.js
https://www.clarity.ms/tag/abc123
https://static.hotjar.com/c/hotjar-123.js
https://www.redditstatic.com/ads/pixel.js
https://cdn.taboola.com/libtrc/unip/1/tfa.js
https://amplify.outbrain.com/cp/obtp.js
https://c.amazon-adsystem.com/aat/amzn.js
https://cdn.segment.com/v1/projects/wk/settings
https://sr-client-cfg.amplitude.com/config/k
https://api-js.mixpanel.com/flags/?a=1
https://mc.yandex.ru/metrika/tag.js
https://static.klaviyo.com/onsite/js/klaviyo.js
https://notgoogle-analytics.com/x`.split("\n");

const kept = (url) => COLLECTION_PATTERNS.some((p) => new RegExp(p, "i").test(url));

test("test mode answers the endpoints the CLI answers, and nothing else", () => {
  for (const url of COLLECTED) {
    assert.ok(isCollectionEndpoint(url), `the CLI answers ${url}`);
    assert.ok(kept(url), `test mode answers ${url}`);
  }
  for (const url of LEFT_ALONE) {
    assert.ok(!isCollectionEndpoint(url), `the CLI leaves ${url}`);
    assert.ok(!kept(url), `test mode leaves ${url}`);
  }
});

test("test mode rules cover one tab, never the page itself, and have their own numbers", () => {
  const rules = rulesFor(7, 100);
  assert.equal(new Set(rules.map((r) => r.id)).size, rules.length);
  assert.equal(rules[0].id, 100);
  for (const r of rules) {
    assert.deepEqual(r.condition.tabIds, [7]);
    assert.ok(!r.condition.resourceTypes.includes("main_frame"));
    assert.ok(isLocalAnswer(r.action.redirect.url));
  }
  assert.ok(!isLocalAnswer("https://www.google.com/g/collect"));
});

test("GA4 can be let through on its own, but not by way of a server container", () => {
  const ga4 = COLLECTED.filter((url) => new RegExp(GA4_PATTERN, "i").test(url)).map((url) => new URL(url).hostname);
  assert.deepEqual(ga4, ["region1.google-analytics.com", "www.google-analytics.com"]);
  const rules = rulesFor(7, 100, { ga4: true });
  const last = rules.at(-1);
  assert.equal(new Set(rules.map((r) => r.id)).size, rules.length);
  assert.deepEqual([last.action.type, last.condition.tabIds], ["allow", [7]]);
  assert.ok(rules.slice(0, -1).every((r) => r.priority < last.priority));
});

const SITE = "https://shop.example.com/";
const events = (status) => [
  { t: 1, seq: 1, kind: "step", action: "navigate", url: SITE, label: "Home" },
  { t: 2, seq: 2, kind: "request", requestId: "a", method: "GET", type: "xhr", url: "https://region1.google-analytics.com/g/collect?v=2&tid=G-X&en=page_view&dl=https%3A%2F%2Fshop.example.com%2F" },
  { t: 3, seq: 3, kind: "status", requestId: "a", ...status },
];

test("a test mode recording is not a live run, unless a hit got through", () => {
  const run = buildRun(events({ status: 204, local: true }), { site: SITE, testMode: "all" });
  assert.equal(run.live, false);
  assert.equal(run.network[0].blocked, true);
  assert.equal(run.hits.length, 1);
  assert.equal(buildRun(events({ status: 204 }), { site: SITE, testMode: "all" }).live, true, "the platform answered");
  assert.equal(buildRun(events({ status: 204 }), { site: SITE, testMode: "ads" }).live, "ga4");
  assert.equal(buildRun(events({ status: 204 }), { site: SITE }).live, true);
});

test("a consent choice sent from the extension is marked, and the run's note says so", () => {
  const list = [...events({ status: 204 }), { t: 4, seq: 4, kind: "step", action: "manual", consentTest: "denied", label: "Consent test: all denied" }];
  const run = buildRun(list, { site: SITE });
  assert.equal(run.steps[1].consentTest, "denied");
  assert.match(run.note, /does not show that the site's own banner works/);
  assert.doesNotMatch(buildRun(events({ status: 204 }), { site: SITE }).note, /banner/);
});

const digest = (text, encoding = "hex") => createHash("sha256").update(text).digest(encoding);

test("customer data that holds nothing is told from real hashes and from plain data", () => {
  const read = (params) => { const found = { fields: [], plain: [] }; const out = redactParams(params, found); return { ...found, out }; };
  assert.deepEqual(read({ "ud[em]": digest("") }).empty, ["ud[em]"]);
  assert.deepEqual(read({ "ud[ph]": digest("undefined") }).empty, ["ud[ph]"]);
  assert.deepEqual(read({ em: `tv.1~em.${digest("jane@mail.example", "base64url")}~ph.${digest("null", "base64url")}` }).empty, ["ph"]);
  assert.equal(read({ "ud[em]": digest("jane@mail.example") }).empty, undefined);
  const word = read({ "ud[em]": "undefined" });
  assert.deepEqual([word.empty, word.plain], [["ud[em]"], []], "a placeholder word is nobody's personal data");
  assert.match(word.out["ud[em]"], /^\[redacted/);
  assert.deepEqual(read({ "ud[em]": "jane@mail.example" }).plain, ["ud[em]"]);
});

test("a hit with empty customer data is a warning in both languages", () => {
  const url = `https://www.facebook.com/tr/?id=1&ev=Purchase&ud[em]=${digest("")}&dl=${encodeURIComponent(SITE)}`;
  const run = buildRun([{ t: 1, seq: 1, kind: "step", action: "navigate", url: SITE, label: "Home" }, { t: 2, seq: 2, kind: "request", requestId: "m", method: "GET", type: "image", url }], { site: SITE });
  for (const lang of ["en", "tr"]) {
    const found = checkRun({ events: [] }, run, { lang }).filter((f) => f.check === "user_data_empty");
    assert.equal(found.length, 1);
    assert.equal(found[0].severity, "warning");
    assert.match(found[0].detail, /Purchase.*ud\[em\]/);
  }
});

test("a finding copied as a ticket carries its facts, with user data redacted", () => {
  const text = ticketText({
    title: "GA4 \"purchase\" has no currency.", severity: "Broken", text: "GA4 drops its revenue.", fix: "Send currency.", platform: "GA4", event: "purchase", step: "Thank you",
    page: "https://shop.example.com/thanks?email=jane@mail.example", request: "https://region1.google-analytics.com/g/collect?v=2&en=purchase&ep.email=jane@mail.example", tags: ["GA4 purchase"],
  }, messages("en").extension.ticket);
  assert.match(text, /^## GA4 "purchase" has no currency\.\n\nGA4 drops its revenue\.\n\n- \*\*Severity:\*\* Broken\n- \*\*Platform:\*\* GA4 · purchase\n/);
  assert.match(text, /\*\*In the container\*\*\n- GA4 purchase\n\n\*\*Fix:\*\* Send currency\.\n$/);
  assert.ok(!text.includes("jane"), text);
});
