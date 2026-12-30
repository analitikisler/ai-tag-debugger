// End-to-end check of the Chrome extension: loads extension/ in Chromium exactly as shipped, records a shopping journey
// on the demo shop through the panel, stops, and checks the run, the findings and the report tab. Not part of
// `npm test` (it needs a browser); run it with `npm run test:extension`. Nothing leaves the machine: no proxy is used
// and every host but localhost is unresolvable.
import { createServer } from "node:http";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { copyCore } from "./extension.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SHOP = path.join(ROOT, "examples", "demo-shop");

// A Tag Manager container export for the demo shop: one tag fires on the purchase, the other only in another currency.
const equals = (a, b) => ({ type: "EQUALS", parameter: [{ key: "arg0", value: a }, { key: "arg1", value: b }] });
const onPurchase = { type: "CUSTOM_EVENT", customEventFilter: [equals("{{_event}}", "purchase")] };
const gaTag = (tagId, name, trigger) => ({ tagId, name, type: "gaawe", parameter: [{ key: "eventName", value: "purchase" }], firingTriggerId: [trigger] });
const CONTAINER = { exportFormatVersion: 2, containerVersion: {
  container: { publicId: "GTM-E2E", usageContext: ["WEB"] },
  tag: [gaTag("1", "GA4 purchase", "10"), gaTag("2", "Purchase in USD only", "11")],
  trigger: [{ triggerId: "10", name: "CE purchase", ...onPurchase }, { triggerId: "11", name: "CE purchase USD", ...onPurchase, filter: [equals("{{DLV currency}}", "USD")] }],
  variable: [{ variableId: "1", name: "DLV currency", type: "v", parameter: [{ key: "name", value: "ecommerce.currency" }, { key: "dataLayerVersion", value: "2" }] }],
} };

const PUBLISHED = { resource: {
  version: "7", macros: [{ function: "__e" }], tags: [{ function: "__gaawe", vtp_eventName: "sign_up", tag_id: 1 }],
  predicates: [{ function: "_eq", arg0: ["macro", 0], arg1: "sign_up" }], rules: [[["if", 0], ["add", 0]]],
} };

// A stand-in for the ai tagging server: /g/collect keeps a trace of each hit, and the admin API answers with them in
// the shape the real server uses (src/traces.rs there), behind the same bearer token check.
const ADMIN_TOKEN = "e2e-admin-token";
const traces = [];
function tagServer(req, res, url) {
  if (url.pathname === "/g/collect") {
    const id = traces.length + 1;
    traces.push({
      id, at: Date.now(), status: 204, error: null,
      request: { method: req.method, path: url.pathname, query: url.search.slice(1), headers: [], body: "" }, gpc: req.headers["sec-gpc"] ?? null,
      result: {
        claimed_by: "GA4", client_error: null, response: { status: 204 }, events: [{ event_name: url.searchParams.get("en") }],
        tags: [{ tag: "GA4", event: 0, outcome: "success", error: null }],
        sends: [{ from: "GA4", method: "POST", url: "https://region1.google-analytics.com/g/collect", result: { Ok: 204 } }],
        logs: [], triggers: [{ event: 0, tag: "Meta CAPI", fired: false, enabled: true, conditions: [] }],
      },
    });
    res.writeHead(204, { "x-tagging-server": "ai-tagging-server" }).end();
    return true;
  }
  if (!url.pathname.startsWith("/admin/api/traces")) return false;
  if (req.headers.authorization !== `Bearer ${ADMIN_TOKEN}`) { res.writeHead(401).end(); return true; }
  const json = (v) => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(v));
  const one = /^\/admin\/api\/traces\/(\d+)$/.exec(url.pathname);
  if (one) return json(traces[Number(one[1]) - 1]), true;
  const after = Number(url.searchParams.get("after") ?? 0);
  json({ traces: traces.filter((t) => t.id > after).reverse().map((t) => ({ id: t.id, at: t.at, path: t.request.path })), latest: traces.length, oldest: traces.length ? 1 : null });
  return true;
}

// A stand-in for Google's server-side GTM under /sgtm: /gtm/debug opens a preview session, a hit that carries the
// preview cookies is queued, and /gtm/get_memo answers with it in the stream's real format (test/fixtures/), or with
// 204 after a while, as the real one does after about 20 s.
const memoTemplate = (await readFile(path.join(ROOT, "test", "fixtures", "sgtm-memo.txt"), "utf8")).replace(/^\)\]\}'\n/, "");
const memoQueue = [];
let memoWaiter = null;
function sgtmServer(req, res, url) {
  if (url.pathname === "/sgtm/gtm/debug") {
    res.writeHead(200, { "content-type": "text/html" }).end('<!DOCTYPE html><html><head><meta name="sgtm:debug-session" content="e2esession01"></head></html>');
    return true;
  }
  if (url.pathname === "/sgtm/g/collect") {
    const cookies = String(req.headers.cookie ?? "");
    // Only the newest preview link counts, as when Preview is pressed again in Tag Manager.
    if (cookies.includes("gtm_debug=GTM-E2E0001=e2esession01") && cookies.includes("gtm_auth=GTM-E2E0001=e2eauth02")) {
      const path0 = (url.pathname + url.search).replace(/^\/sgtm/, "");
      memoQueue.push(memoTemplate.replace(/\/g\/collect\?v=2[^"]*/g, path0).replace(/1a1bf6d7c7f044b4a1af2/g, `group${memoQueue.length}`));
      memoWaiter?.();
    }
    res.writeHead(200).end();
    return true;
  }
  if (url.pathname === "/sgtm/gtm/get_memo") {
    const answer = () => {
      memoWaiter = null;
      if (!memoQueue.length) return res.writeHead(204).end();
      const all = memoQueue.splice(0).map((t) => Object.values(JSON.parse(t))[0]).flat();
      res.writeHead(200, { "content-type": "application/json" }).end(`)]}'\n${JSON.stringify({ "GTM-E2E0001": all })}`);
    };
    if (memoQueue.length) return answer(), true;
    const timer = setTimeout(answer, 3000);
    memoWaiter = () => { clearTimeout(timer); answer(); };
    return true;
  }
  return false;
}

function serveShop() {
  const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css" };
  const server = createServer(async (req, res) => {
    if (tagServer(req, res, new URL(req.url, "http://x"))) return;
    if (sgtmServer(req, res, new URL(req.url, "http://x"))) return;
    // A page whose Google tag sends to a server-side GTM container under /sgtm, with its cookies.
    if (new URL(req.url, "http://x").pathname === "/sgtm.html") {
      return res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(`<!doctype html><title>sGTM</title><script>
setTimeout(() => fetch("/sgtm/g/collect?v=2&tid=G-SGTM1&cid=7.7&_p=" + Date.now() + "&_s=1&en=page_view", { credentials: "include", keepalive: true }), 300);
</script>`);
    }
    // A page whose Google tag sends to the site's own server container, as server_container_url makes it.
    if (new URL(req.url, "http://x").pathname === "/sst.html") {
      return res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(`<!doctype html><title>Server</title><script>
fetch("/g/collect?v=2&tid=G-SST1&cid=9.9&_p=" + Date.now() + "&_s=1&en=page_view", { keepalive: true });
</script>`);
    }
    // A page that sends a GA4 hit as it is left, as gtag's user_engagement does, named after which load of the
    // page sent it, so the recording can tell the page it reloads from the page it records. Its security policy
    // refuses the Meta pixel, and the stand-in ad blocker below stops its Microsoft Ads one.
    if (new URL(req.url, "http://x").pathname === "/beacon.html") {
      return res.writeHead(200, { "content-type": "text/html; charset=utf-8", "content-security-policy": "img-src 'self' https://bat.bing.com" }).end(`<!doctype html><title>Beacon</title><script>
new Image().src = "https://www.facebook.com/tr/?id=1&ev=PageView";
new Image().src = "https://bat.bing.com/action/0?ti=1&evt=pageLoad";
const ga = (en) => navigator.sendBeacon("https://region1.google-analytics.com/g/collect?v=2&tid=G-BEACON1&cid=1.1&en=" + en);
const n = Number(sessionStorage.getItem("loads") || 0) + 1;
sessionStorage.setItem("loads", n);
addEventListener("pagehide", () => ga("goodbye_load_" + n));
ga("page_view_load_" + n);
</script>`);
    }
    // A page with its Tag Manager container on its own domain. The script would break the page if it ran in the panel.
    const at = new URL(req.url, "http://x").pathname;
    if (at === "/live.html") return res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end('<!doctype html><title>Live</title><script>window.dataLayer = [{ event: "sign_up" }];</script><script async src="/gtm.js?id=GTM-LIVE1"></script>');
    if (at === "/gtm.js") return res.writeHead(200, { "content-type": "text/javascript" }).end(`var data = ${JSON.stringify(PUBLISHED)};`);
    const file = path.join(SHOP, new URL(req.url, "http://x").pathname.replace(/^\/$/, "/index.html"));
    if (!file.startsWith(SHOP + path.sep)) return res.writeHead(403).end();
    let body;
    try { body = await readFile(file); } catch { return res.writeHead(404).end(); }
    res.writeHead(200, { "content-type": types[path.extname(file)] ?? "application/octet-stream" }).end(body);
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

/** The extension's service worker once its extension APIs exist: right after launch, a first call can land before. */
async function workerOf(context) {
  const sw = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  for (let i = 0; i < 100; i++) {
    if (await sw.evaluate(() => typeof globalThis.chrome?.tabs === "object").catch(() => false)) return sw;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("The extension's service worker never got its APIs.");
}

const work = await mkdtemp(path.join(tmpdir(), "aitd-ext-"));
const server = await serveShop();
const base = `http://localhost:${server.address().port}`;
let context;
try {
  await copyCore();
  // A second extension that blocks one ad host, as an ad blocker does.
  const blocker = path.join(work, "blocker");
  await mkdir(blocker);
  await writeFile(path.join(blocker, "manifest.json"), JSON.stringify({ manifest_version: 3, name: "blocker", version: "1", permissions: ["declarativeNetRequest"], declarative_net_request: { rule_resources: [{ id: "r", enabled: true, path: "rules.json" }] } }));
  await writeFile(path.join(blocker, "rules.json"), JSON.stringify([{ id: 1, action: { type: "block" }, condition: { urlFilter: "||bat.bing.com" } }]));
  const launch = (dir, profile) => chromium.launchPersistentContext(path.join(work, profile), {
    channel: "chromium", headless: !process.argv.includes("--headed"),
    args: [`--disable-extensions-except=${dir},${blocker}`, `--load-extension=${dir},${blocker}`, "--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1"],
  });

  // As shipped, before anything is recorded: the panel names the site and offers Record.
  const shipped = await launch(path.join(ROOT, "extension"), "profile-shipped");
  try {
    const sw = await workerOf(shipped);
    const page = await shipped.newPage();
    await page.goto(`${base}/`);
    const tab = await sw.evaluate(async (url) => (await globalThis.chrome.tabs.query({ url: `${url}/*` }))[0]?.id, base);
    assert.ok(tab, "the worker can find the tab by its address");
    // The first-run tour is skipped, as a returning user would have; the panel then opens on setup.
    await sw.evaluate(() => globalThis.chrome.storage.local.set({ onboarded: true }));
    const p = await shipped.newPage();
    await p.goto(`chrome-extension://${new URL(sw.url()).host}/panel/panel.html?tab=${tab}`);
    await p.waitForFunction(() => document.getElementById("host").textContent === "localhost", null, { timeout: 10_000 }).catch(() => {});
    assert.equal(await p.textContent("#host"), "localhost", "the panel names the site");
    assert.equal(await p.isEnabled("#record"), true, "Record can be pressed");
  } finally {
    await shipped.close();
  }

  context = await launch(path.join(ROOT, "extension"), "profile");
  const worker = await workerOf(context);
  const id = new URL(worker.url()).host;

  const shop = await context.newPage();
  await shop.goto(`${base}/`);
  const tabId = await worker.evaluate(async (url) => (await globalThis.chrome.tabs.query({ url: `${url}/*` }))[0].id, base);
  await worker.evaluate(() => globalThis.chrome.storage.local.set({ onboarded: true }));
  const panel = await context.newPage();
  const errors = [];
  panel.on("pageerror", (e) => errors.push(e.message));
  await panel.goto(`chrome-extension://${id}/panel/panel.html?tab=${tabId}`);
  // Setup: the plan, then Start recording (the platforms are the ones found on the page, or the defaults).
  await panel.waitForSelector("#record");
  await panel.setInputFiles("#planFile", path.join(ROOT, "examples", "measurement-plan.json"));
  await panel.waitForSelector(".file");
  const gtmFile = path.join(work, "container.json");
  await writeFile(gtmFile, JSON.stringify(CONTAINER));
  await panel.setInputFiles("#gtmFile", gtmFile);
  await panel.waitForFunction(() => document.querySelectorAll(".file").length === 2);
  await panel.click("#record");
  await panel.waitForSelector("#stop:not([hidden])");

  // The journey: accept consent, open a product, add it to the cart, check out and pay.
  await shop.waitForLoadState("load");
  await shop.click("#consent-accept");
  await shop.locator("#products a").first().click();
  await shop.waitForLoadState("load");
  await shop.locator("button", { hasText: /add to cart/i }).first().click();
  await panel.fill("#stepName", "Cart");
  await panel.click("#stepForm button[type=submit]");
  await shop.goto(`${base}/cart.html`);
  await shop.click("#checkout-btn");
  await shop.waitForLoadState("load");
  await shop.fill("[name=name]", "Test");
  await shop.fill("[name=email]", "jane@mail.example");
  await shop.fill("[name=address]", "Test");
  await shop.selectOption("[name=payment]", { index: 1 });
  await shop.click("#checkout-form button[type=submit]");
  await shop.waitForURL(/thanks\.html/);
  await shop.waitForTimeout(1500);

  await panel.click("#stop");
  await panel.waitForSelector("#verdict:not(:empty)", { timeout: 15_000 });
  const result = await panel.evaluate(async () => {
    const { listRecordings, getEvents } = await import("../lib/store.js");
    const { buildRun } = await import("../lib/run.js");
    const { analyze } = await import("../lib/analyze.js");
    const [rec] = await listRecordings();
    const run = buildRun(await getEvents(rec.id), { site: rec.site, startedAt: rec.startedAt });
    const { findings } = analyze(run, { plan: rec.plan?.plan ?? null });
    return { rec: rec.id, steps: run.steps.map((s) => s.label), urls: run.steps.map((s) => s.url ?? ""), hits: run.hits.map((h) => `${h.platform}:${h.name}`), pushes: run.dataLayerLog.length, checks: findings.map((f) => `${f.check}:${f.event ?? ""}`) };
  });
  assert.ok(result.steps.includes("Cart"), "the named step");
  // Steps are named after the page title; the page they are on is in their address.
  assert.ok(result.urls.some((u) => u.includes("thanks.html")), "a step per page load");
  for (const hit of ["ga4:page_view", "ga4:add_to_cart", "ga4:purchase", "meta:Purchase"]) assert.ok(result.hits.includes(hit), hit);
  assert.ok(result.pushes > 10, "dataLayer pushes are recorded without a GTM container");
  assert.ok(result.checks.includes("duplicate:add_to_cart"), "the demo shop's double add_to_cart is caught");

  // Explain with AI, against a stand-in for the service: nothing goes out before a key is saved and the button pressed,
  // the request holds no email address, and a failure and then the answer are shown.
  const asked = [];
  const lists = [];
  await panel.route("https://api.anthropic.com/**", (route) => {
    if (route.request().url().includes("/v1/models")) {
      lists.push(route.request());
      return route.fulfill({ contentType: "application/json", body: JSON.stringify({ data: [{ id: "claude-next", display_name: "Claude Next", created_at: "2027-01-01T00:00:00Z", max_tokens: 128000 }] }) });
    }
    asked.push({ headers: route.request().headers(), body: route.request().postDataJSON() });
    if (asked.length === 1) return route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ error: { type: "authentication_error", message: "invalid x-api-key" } }) });
    const data = JSON.parse(/<captured_data>\n([\s\S]*)\n<\/captured_data>/.exec(asked.at(-1).body.messages[0].content[0].text)[1]);
    const answer = JSON.stringify({
      summary: { headline: "`add_to_cart` is sent **2** times", points: [{ severity: "risk", text: "Cart numbers are doubled." }], also_check: ["The banner click"] },
      explanations: data.findings.map((f) => ({ finding: f.index, impact: "Counts are too high.", likely_cause: `Two tags send \`${f.event}\`.`, fix_steps: ["Open Tag Manager", "Pause one tag"] })),
    });
    const events = [{ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: answer } }, { type: "message_delta", delta: { stop_reason: "end_turn" } }, { type: "message_stop" }];
    return route.fulfill({ contentType: "text/event-stream", body: events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join("") });
  });
  await panel.click("#aiExplain");
  await panel.waitForSelector("#aiKey");
  await panel.click("#aiSave");
  await panel.waitForSelector("text=Enter an API key.");
  await panel.fill("#aiKey", "sk-ant-e2e");
  await panel.click("#aiSave");
  await panel.waitForSelector("#ai >> text=api.anthropic.com");
  assert.equal(asked.length + lists.length, 0, "nothing is sent by saving a key");
  // The model comes from the service's own list, which the settings fetch once a key is saved.
  await panel.click("#aiSettings");
  await panel.waitForSelector('#aiModel option[value="claude-next"]', { state: "attached" });
  assert.deepEqual([lists.length, lists[0].method(), lists[0].postData(), lists[0].headers()["x-api-key"]], [1, "GET", null, "sk-ant-e2e"], "only the key goes out for the list");
  await panel.selectOption("#aiModel", "claude-next");
  await panel.click("#aiSave");
  await panel.waitForSelector("#ai >> text=claude-next");
  await panel.click("#aiExplain");
  await panel.waitForSelector("#ai >> text=Claude refused the API key");
  await panel.click("#aiExplain");
  await panel.waitForSelector("#ai >> text=Cart numbers are doubled.");
  assert.equal(asked[1].headers["x-api-key"], "sk-ant-e2e");
  assert.equal(asked[1].body.model, "claude-next", "the chosen model is the one asked");
  assert.ok(!JSON.stringify(asked[1].body).includes("jane@mail.example"), "no email address in the request");
  assert.ok(await panel.locator(".find .ailines").count() > 0, "explanations sit in their findings");
  assert.ok(!(await panel.innerText("#app")).includes("sk-ant-e2e"));

  const report = await context.newPage();
  await report.goto(`chrome-extension://${id}/report/report.html?rec=${encodeURIComponent(result.rec)}&lang=tr`);
  await report.waitForFunction(() => !document.getElementById("frame").hidden);
  const frame = report.frames().find((f) => f.url().endsWith("sandbox.html"));
  await frame.waitForSelector("text=localhost");
  assert.equal(await frame.evaluate(() => document.documentElement.lang), "tr");
  assert.match(await frame.evaluate(() => document.body.textContent), /Pause one tag/, "the report has the explanations");
  // The sandbox's own policy applies on top of the report's, so it has to let the report's inlined fonts load too.
  const faces = await frame.evaluate(async () => (await Promise.all(["16px Gabarito", "16px 'Azeret Mono'"].map((f) => document.fonts.load(f)))).map((list) => list.map((x) => x.status)));
  assert.deepEqual(faces, [["loaded"], ["loaded"]], "the report's fonts load in the sandbox");
  // The container export: the purchase push says which tag it fired and which condition stopped the other.
  await panel.click('[data-tab="dataLayer"]');
  await panel.locator(".dl", { hasText: /^#\d+purchase/ }).last().click();
  await panel.waitForSelector(".gtmtags li");
  const tags = await panel.locator(".gtmtags li").allInnerTexts();
  assert.match(tags.join("\n"), /GA4 purchase · should have fired/);
  assert.match(tags.join("\n"), /Purchase in USD only · did not fire\s+.*ecommerce\.currency/);

  // A second, shorter recording compared with the first: the home page was opened again, the thank-you page was not.
  await panel.click("#startOver");
  await panel.click("#resetGo");
  await panel.waitForSelector("#record");
  await shop.goto(`${base}/`);
  await panel.click("#record");
  await panel.waitForSelector("#stop:not([hidden])");
  await shop.waitForLoadState("load");
  await shop.waitForTimeout(1000);
  await panel.click("#stop");
  await panel.click("#diffStart");
  const diff = await panel.innerText("#diff");
  assert.match(diff, /Not seen: the page was not opened this time[\s\S]*GA4 purchase/);
  assert.deepEqual(errors, [], "no errors in the panel");
  // Recording starts with a reload: the page being left still sends its goodbye hit (load 1), which belongs to the
  // visit before the recording, so it must not be recorded; the reloaded page's own hit (load 2) must be.
  const beaconTab = await context.newPage();
  await beaconTab.goto(`${base}/beacon.html`);
  const beaconTabId = await worker.evaluate(async (url) => (await globalThis.chrome.tabs.query({ url: `${url}/beacon.html` }))[0].id, base);
  const beaconPanel = await context.newPage();
  await beaconPanel.goto(`chrome-extension://${id}/panel/panel.html?tab=${beaconTabId}`);
  // The site's last recording is on screen; Start over (keeping it in History) goes back to setup.
  await beaconPanel.click("#startOver");
  await beaconPanel.click("#resetGo");
  await beaconPanel.click("#record");
  await beaconPanel.waitForSelector("#stop:not([hidden])");
  await beaconTab.waitForLoadState("load");
  await beaconTab.waitForTimeout(1500);
  await beaconPanel.click("#stop");
  await beaconPanel.waitForTimeout(500);
  const beaconHits = await beaconPanel.evaluate(async () => {
    const { listRecordings, getEvents } = await import("../lib/store.js");
    const [rec] = await listRecordings();
    return (await getEvents(rec.id)).filter((e) => e.kind === "request").map((e) => new URL(e.url).searchParams.get("en"));
  });
  assert.ok(beaconHits.includes("page_view_load_2"), `the reloaded page's hit is recorded (${beaconHits.join(", ")})`);
  assert.ok(!beaconHits.includes("goodbye_load_1"), `the page being left is not (${beaconHits.join(", ")})`);

  const lost = await beaconPanel.evaluate(async () => {
    const { listRecordings, getEvents } = await import("../lib/store.js");
    const { buildRun } = await import("../lib/run.js");
    const { analyze } = await import("../lib/analyze.js");
    const [rec] = await listRecordings();
    return analyze(buildRun(await getEvents(rec.id), { site: rec.site })).findings.filter((f) => /^hit_(csp_)?blocked$/.test(f.check)).map((f) => `${f.severity}:${f.check}: ${f.detail}`);
  });
  assert.ok(lost.some((x) => /^broken:hit_csp_blocked: .*Meta.*img-src.*www\.facebook\.com/.test(x)), `the site's policy is named (${lost.join(" | ")})`);
  assert.ok(lost.some((x) => /^info:hit_blocked: .*\(Microsoft Ads\)/.test(x)), `the ad blocker is named (${lost.join(" | ")})`);

  // Test mode: the page's beacons and pixels are recorded, and none of them leaves the browser. The consent buttons
  // reach the Google tag, and a finding copies as text.
  const testTab = await context.newPage();
  await testTab.goto(`${base}/sst.html`);
  const testTabId = await worker.evaluate(async (url) => (await globalThis.chrome.tabs.query({ url: `${url}/sst.html` }))[0].id, base);
  const testPanel = await context.newPage();
  testPanel.on("pageerror", (e) => errors.push(e.message));
  await testPanel.goto(`chrome-extension://${id}/panel/panel.html?tab=${testTabId}`);
  await testPanel.click("#startOver");
  await testPanel.click("#resetGo");
  await testPanel.click("label[for=optTest]");
  await testTab.waitForTimeout(500);
  const sentBefore = traces.length;
  await testPanel.click("#record");
  await testPanel.waitForSelector("#testBanner");
  await testTab.waitForLoadState("load");
  await testTab.evaluate(() => {
    navigator.sendBeacon("/g/collect?v=2&tid=G-SST1&cid=9.9&en=beacon_event", "x=1");
    new Image().src = "/g/collect?v=2&tid=G-SST1&cid=9.9&en=image_event";
    window.gtag = function () { window.dataLayer.push(arguments); };
    window.dataLayer ??= [];
    window.gtag("consent", "default", { ad_storage: "denied", analytics_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" });
  });
  await testPanel.click('[data-tab="consent"]');
  await testPanel.click("#consentGrant");
  await testPanel.waitForSelector("#consentTested");
  await testTab.waitForTimeout(500);
  await testPanel.click("#stop");
  await testPanel.waitForSelector("#verdict:not(:empty)");
  const tested = await testPanel.evaluate(async () => {
    const { listRecordings, getEvents } = await import("../lib/store.js");
    const { buildRun } = await import("../lib/run.js");
    const { analyze } = await import("../lib/analyze.js");
    const [rec] = await listRecordings();
    const run = buildRun(await getEvents(rec.id), { site: rec.site, startedAt: rec.startedAt, testMode: rec.testMode });
    return { live: run.live, hits: run.hits.map((h) => h.name), status: run.network.map((c) => [c.blocked, c.status]), pushes: JSON.stringify(run.dataLayerLog.map((p) => p.value)), checks: analyze(run).findings.map((f) => f.check), rules: (await globalThis.chrome.declarativeNetRequest.getSessionRules()).length };
  });
  assert.equal(traces.length, sentBefore, "no hit reached the server in test mode");
  for (const name of ["page_view", "beacon_event", "image_event"]) assert.equal(tested.hits.filter((h) => h === name).length, 1, `${name} is recorded once (${tested.hits})`);
  assert.equal(tested.live, false);
  assert.ok(tested.status.every(([blocked, status]) => blocked && status === 204), JSON.stringify(tested.status));
  assert.match(tested.pushes, /"update",\{"ad_storage":"granted"/);
  assert.ok(!tested.checks.some((c) => /^hit_/.test(c)), String(tested.checks));
  assert.equal(tested.rules, 0, "the rules go when the recording stops");
  await testPanel.evaluate(() => { navigator.clipboard.writeText = async (text) => { window.copied = text; }; });
  await testPanel.locator(".ticket").first().click();
  assert.match(await testPanel.evaluate(() => window.copied), /^## .+\n[\s\S]*\*\*Severity:\*\*/);
  await testTab.evaluate(() => fetch("/g/collect?v=2&tid=G-SST1&cid=9.9&en=after_stop"));
  assert.equal(traces.length, sentBefore + 1, "hits are sent again after Stop");
  // The choice is remembered; the recordings below need their hits to arrive.
  await testPanel.evaluate(() => globalThis.chrome.storage.local.set({ setupOptions: {} }));
  await testPanel.close();
  await testTab.close();

  // A banner that refuses everything through the IAB framework, Global Privacy Control on, and only GA4 let through.
  const tcfTab = await context.newPage();
  await tcfTab.addInitScript(() => {
    window.__tcfapi = (cmd, v, cb) => cb({ listenerId: 1, gdprApplies: true, purpose: { consents: {} }, vendor: { consents: {} } }, true);
  });
  await tcfTab.goto(`${base}/sst.html?tcf`);
  assert.notEqual(await tcfTab.evaluate(() => navigator.globalPrivacyControl), true);
  const tcfTabId = await worker.evaluate(async () => (await globalThis.chrome.tabs.query({})).find((t) => t.url?.endsWith("/sst.html?tcf")).id);
  const tcfPanel = await context.newPage();
  tcfPanel.on("pageerror", (e) => errors.push(e.message));
  await tcfPanel.goto(`chrome-extension://${id}/panel/panel.html?tab=${tcfTabId}`);
  await tcfPanel.click("#startOver");
  await tcfPanel.click("#resetGo");
  for (const key of await tcfPanel.$$eval(".pick", (list) => list.filter((n) => (n.getAttribute("aria-pressed") === "true") !== (n.dataset.platform === "ga4")).map((n) => n.dataset.platform))) await tcfPanel.click(`[data-platform="${key}"]`);
  await tcfPanel.click("label[for=optBlock]");
  await tcfPanel.click("label[for=optGpc]");
  const tcfBefore = traces.length;
  await tcfPanel.click("#record");
  await tcfPanel.waitForSelector("#blockBanner");
  await tcfTab.waitForLoadState("load");
  await tcfTab.evaluate(() => {
    navigator.sendBeacon("/g/collect?v=2&tid=G-SST1&cid=9.9&en=tcf_event&gcs=G111");
    new Image().src = "https://www.facebook.com/tr/?id=1&ev=PageView";
  });
  await tcfTab.waitForTimeout(3000);
  assert.equal(await tcfTab.evaluate(() => navigator.globalPrivacyControl), true, "the page is told about Global Privacy Control");
  await tcfPanel.click("#stop");
  await tcfPanel.waitForSelector("#verdict:not(:empty)");
  await tcfPanel.waitForSelector("text=refuses storing data on the device");
  assert.match(await tcfPanel.innerText(".coverage"), /Not reached: view_item_list, /);
  assert.equal(await tcfPanel.locator("text=Meta also sent data").count(), 0, "a blocked platform sent nothing");
  const [har] = await Promise.all([tcfPanel.waitForEvent("download"), tcfPanel.click("text=/^HAR$/")]);
  const harLog = JSON.parse(await readFile(await har.path(), "utf8")).log;
  assert.ok(harLog.entries.some((e) => e.request.url.includes("en=tcf_event")));
  await tcfPanel.click('[data-tab="consent"]');
  await tcfPanel.waitForSelector("text=0 of 11 purposes");
  await tcfPanel.waitForSelector("text=Global Privacy Control on");
  const meta = await tcfPanel.evaluate(async () => {
    const { listRecordings, getEvents } = await import("../lib/store.js");
    const events = await getEvents((await listRecordings())[0].id);
    const sent = events.find((e) => e.kind === "request" && e.url.includes("facebook.com/tr"));
    return events.find((e) => e.kind === "status" && e.requestId === sent?.requestId)?.error;
  });
  assert.equal(meta, "net::ERR_BLOCKED_BY_CLIENT", "a platform not selected is blocked");
  assert.ok(traces.length > tcfBefore && traces.slice(tcfBefore).every((t) => t.gpc === "1"), "hits carry Sec-GPC");
  await tcfTab.reload();
  assert.notEqual(await tcfTab.evaluate(() => navigator.globalPrivacyControl), true, "and not after Stop");
  assert.equal(await worker.evaluate(async () => (await globalThis.chrome.declarativeNetRequest.getSessionRules()).length), 0);
  await tcfPanel.evaluate(() => globalThis.chrome.storage.local.set({ setupOptions: {}, platforms: {} }));
  await tcfPanel.close();
  await tcfTab.close();

  // DebugView marks go on GA4's hits while test mode holds the rest back; the recording keeps the hit as it was, once.
  const debugTab = await context.newPage();
  await debugTab.goto(`${base}/sst.html?debug`);
  const debugTabId = await worker.evaluate(async () => (await globalThis.chrome.tabs.query({})).find((t) => t.url?.endsWith("/sst.html?debug")).id);
  const debugPanel = await context.newPage();
  debugPanel.on("pageerror", (e) => errors.push(e.message));
  await debugPanel.goto(`chrome-extension://${id}/panel/panel.html?tab=${debugTabId}`);
  await debugPanel.click("#startOver");
  await debugPanel.click("#resetGo");
  for (const opt of ["optTest", "optTestGa4", "optDebug"]) await debugPanel.click(`label[for=${opt}]`);
  await worker.evaluate(() => {
    globalThis.seenDebug = [];
    globalThis.chrome.webRequest.onErrorOccurred.addListener((d) => globalThis.seenDebug.push([d.url, d.error]), { urls: ["https://*.google-analytics.com/*"] });
  });
  await debugPanel.click("#record");
  await debugPanel.waitForSelector("#testBanner");
  await debugTab.waitForLoadState("load");
  // A host that does not exist, so nothing reaches Google.
  await debugTab.evaluate(() => navigator.sendBeacon("https://nohost.google-analytics.com/g/collect?v=2&tid=G-DBG1&cid=9.9&en=debugged", ""));
  await debugTab.waitForTimeout(1500);
  await debugPanel.click("#stop");
  await debugPanel.waitForSelector("#verdict:not(:empty)");
  const debugSeen = await worker.evaluate(() => globalThis.seenDebug);
  assert.equal(debugSeen.length, 1, JSON.stringify(debugSeen));
  assert.match(debugSeen[0][0], /en=debugged&_dbg=1&ep\.debug_mode=true$/);
  const debugKept = await debugPanel.evaluate(async () => {
    const { listRecordings, getEvents } = await import("../lib/store.js");
    return (await getEvents((await listRecordings())[0].id)).filter((e) => e.kind === "request" && e.url.includes("G-DBG1")).map((e) => e.url);
  });
  assert.equal(debugKept.length, 1, "a rewritten hit is recorded once");
  assert.ok(!debugKept[0].includes("_dbg"), "as the site sent it");
  const [csv] = await Promise.all([debugPanel.waitForEvent("download"), debugPanel.click("text=/^timeline\\.csv$/")]);
  assert.match(await readFile(await csv.path(), "utf8"), /,hit,ga4,debugged,/);

  // A HAR file from elsewhere opens as a recording of its own site.
  await debugPanel.click('[data-tab="history"]');
  await debugPanel.setInputFiles("#harFile", { name: "bad.har", mimeType: "application/json", buffer: Buffer.from("{}") });
  await debugPanel.waitForSelector("text=This is not a HAR file.");
  const harEntry = (s, url, mime, status) => ({ startedDateTime: `2026-12-20T10:00:0${s}.000Z`, request: { method: "GET", url, headers: [] }, response: { status, content: { mimeType: mime } } });
  await debugPanel.setInputFiles("#harFile", { name: "phone.har", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ log: { entries: [
    harEntry(1, "https://shop.example.com/", "text/html", 200),
    harEntry(2, "https://region1.google-analytics.com/g/collect?v=2&tid=G-X&cid=1.2&en=purchase&epn.value=5", "", 204),
  ] } })) });
  await debugPanel.waitForSelector("#importBanner");
  await debugPanel.waitForSelector("#verdict:not(:empty)");
  await debugPanel.waitForSelector("text=/purchase.*currency/i");
  await debugPanel.evaluate(async () => {
    const { deleteRecording, listRecordings } = await import("../lib/store.js");
    for (const r of await listRecordings()) if (r.imported) await deleteRecording(r.id);
    await globalThis.chrome.storage.local.set({ setupOptions: {} });
  });
  await debugPanel.close();
  await debugTab.close();

  // The site's own published container: offered in setup, downloaded and read without running it, named in Findings.
  const liveTab = await context.newPage();
  await liveTab.goto(`${base}/live.html`);
  const liveTabId = await worker.evaluate(async (url) => (await globalThis.chrome.tabs.query({ url: `${url}/live.html` }))[0].id, base);
  await worker.evaluate(() => globalThis.chrome.storage.local.set({ containers: {} }));
  const livePanel = await context.newPage();
  livePanel.on("pageerror", (e) => errors.push(e.message));
  await livePanel.goto(`chrome-extension://${id}/panel/panel.html?tab=${liveTabId}`);
  await livePanel.click("#startOver");
  await livePanel.click("#resetGo");
  await livePanel.click("text=Read GTM-LIVE1 from the site");
  await livePanel.waitForSelector("text=GTM-LIVE1 · version 7 · 1 tag");
  await livePanel.click("#record");
  await livePanel.waitForSelector("#stop:not([hidden])");
  await liveTab.waitForLoadState("load");
  await liveTab.waitForTimeout(500);
  // A push of the tester's own: bad JSON is refused, a good one reaches the page and is recorded as a step of its own.
  await livePanel.click('[data-tab="dataLayer"]');
  await livePanel.click("#testPush");
  await livePanel.fill("#testPushText", "{event: 1}");
  await livePanel.click("#testPushSend");
  await livePanel.waitForSelector(".testpush .bad");
  await livePanel.fill("#testPushText", '{"event": "tester_event", "n": 1}');
  await livePanel.click("#testPushSend");
  await livePanel.waitForSelector("text=Test push: tester_event");
  await livePanel.waitForSelector("#testPush");
  assert.equal(await liveTab.evaluate(() => window.dataLayer.filter((p) => p.event === "tester_event" && p.n === 1).length), 1);
  await livePanel.locator(".dl", { hasText: /tester_event/ }).click();
  await livePanel.waitForSelector("text=Edit and resend");
  await livePanel.click("#stop");
  await livePanel.click('[data-tab="dataLayer"]');
  await livePanel.locator(".dl", { hasText: /sign_up/ }).last().click();
  await livePanel.waitForSelector(".gtmtags li");
  assert.match(await livePanel.innerText(".gtmtags li"), /GA4 event: sign_up \(#1\) · should have fired/);
  await livePanel.close();
  await liveTab.close();

  // The ai tagging server: connected for the site in the panel, its trace of the page's hit lands under that hit.
  const sstTab = await context.newPage();
  await sstTab.goto(`${base}/sst.html`);
  const sstTabId = await worker.evaluate(async (url) => (await globalThis.chrome.tabs.query({ url: `${url}/sst.html` }))[0].id, base);
  const sstPanel = await context.newPage();
  sstPanel.on("pageerror", (e) => errors.push(e.message));
  await sstPanel.goto(`chrome-extension://${id}/panel/panel.html?tab=${sstTabId}`);
  // Not connected yet: the server's header alone marks the hit as an ai tagging server's and offers to connect.
  await sstPanel.click("#startOver");
  await sstPanel.click("#resetGo");
  await sstPanel.click("#record");
  await sstPanel.waitForSelector("#stop:not([hidden])");
  await sstTab.waitForLoadState("load");
  await sstTab.waitForTimeout(1500);
  await sstPanel.click("#stop");
  await sstPanel.waitForTimeout(500);
  const named = await sstPanel.evaluate(async () => {
    const { listRecordings, getEvents } = await import("../lib/store.js");
    const { buildModel } = await import("./model.js");
    const [rec] = await listRecordings();
    const row = buildModel(await getEvents(rec.id)).rows.find((r) => r.kind === "hit" && r.e.url.includes("G-SST1"));
    return { route: row?.route?.kind, server: row?.server };
  });
  assert.deepEqual(named, { route: "aits", server: { kind: "aits", detected: true } }, "the header names the server");
  await sstPanel.click("#more");
  await sstPanel.click("text=Server container…");
  await sstPanel.fill("#srvUrl", base);
  await sstPanel.fill("#srvToken", "wrong");
  await sstPanel.click("#srvSave");
  await sstPanel.waitForSelector("text=The admin token was refused.");
  await sstPanel.fill("#srvToken", ADMIN_TOKEN);
  await sstPanel.click("#srvSave");
  await sstPanel.waitForSelector(`text=Connected to ${base}`);
  await sstPanel.keyboard.press("Escape");
  await sstPanel.click("#srvClose", { timeout: 500 }).catch(() => {});
  await sstPanel.click("#startOver");
  await sstPanel.click("#resetGo");
  await sstPanel.click("#record");
  await sstPanel.waitForSelector("#stop:not([hidden])");
  await sstTab.waitForLoadState("load");
  await sstTab.waitForTimeout(4000);
  await sstPanel.click("#stop");
  await sstPanel.waitForTimeout(2500);
  const sst = await sstPanel.evaluate(async () => {
    const { listRecordings, getEvents } = await import("../lib/store.js");
    const { buildModel } = await import("./model.js");
    const [rec] = await listRecordings();
    const model = buildModel(await getEvents(rec.id));
    const row = model.rows.find((r) => r.kind === "hit" && r.e.url.includes("G-SST1"));
    return { route: row?.route?.kind, client: row?.server?.client, sends: row?.server?.sends?.map((x) => `${x.to} ${x.status}`), notFired: row?.server?.notFired?.map((x) => x.tag) };
  });
  assert.equal(sst.route, "aits", `the hit is marked as sent to the ai tagging server (${JSON.stringify(sst)})`);
  assert.equal(sst.client, "GA4");
  assert.deepEqual(sst.sends, ["region1.google-analytics.com/g/collect 204"]);
  assert.deepEqual(sst.notFired, ["Meta CAPI"]);
  // Opened, the hit shows the server's card.
  await sstPanel.click("#tab-events").catch(() => {});
  await sstPanel.locator(".ev", { hasText: "page_view" }).first().click();
  await sstPanel.waitForSelector("text=Claimed by GA4", { timeout: 5000 });
  if (process.argv.includes("--shots")) {
    await sstPanel.click(".rc-h");
    await sstPanel.screenshot({ path: path.join(process.cwd(), "sst-panel.png"), fullPage: true });
  }
  assert.deepEqual(errors, [], "no errors in the panel");

  // Google's server-side GTM. Preview in Tag Manager opens a tab on the server's /gtm/debug: setup offers it, one
  // click connects, and pressing Preview again later gives a new link that the connection takes by itself.
  const gTab = await context.newPage();
  await gTab.goto(`${base}/sgtm.html`);
  const gTabId = await worker.evaluate(async (url) => (await globalThis.chrome.tabs.query({ url: `${url}/sgtm.html` }))[0].id, base);
  const previewTab = await context.newPage();
  await previewTab.goto(`${base}/sgtm/gtm/debug?id=GTM-E2E0001&gtm_auth=e2eauth01&gtm_preview=env-7&hl=en`);
  const gPanel = await context.newPage();
  gPanel.on("pageerror", (e) => errors.push(e.message));
  await gPanel.goto(`chrome-extension://${id}/panel/panel.html?tab=${gTabId}`);
  // The ai tagging server connected above for this same site is disconnected first.
  await gPanel.click("#more");
  await gPanel.click("text=Server container…");
  await gPanel.click("#srvRemove");
  await gPanel.click("#srvClose");
  await gPanel.click("#startOver");
  await gPanel.click("#resetGo");
  await gPanel.waitForSelector("text=Tag Manager preview found: GTM-E2E0001");
  if (process.argv.includes("--shots")) await gPanel.screenshot({ path: path.join(process.cwd(), "setup-found.png"), fullPage: true });
  await gPanel.click("#srvFoundConnect");
  await gPanel.waitForSelector("text=Its preview link is renewed by itself");
  await previewTab.goto(`${base}/sgtm/gtm/debug?id=GTM-E2E0001&gtm_auth=e2eauth02&gtm_preview=env-8&hl=en`);
  await gPanel.waitForSelector("text=the new preview link from Tag Manager is in use");
  await previewTab.close();
  await gPanel.click("#record");
  await gPanel.waitForSelector("#stop:not([hidden])");
  await gTab.waitForLoadState("load");
  await gTab.waitForTimeout(3000);
  await gPanel.click("#stop");
  await gPanel.waitForTimeout(2500);
  const g = await gPanel.evaluate(async () => {
    const { listRecordings, getEvents } = await import("../lib/store.js");
    const { buildModel } = await import("./model.js");
    const [rec] = await listRecordings();
    const row = buildModel(await getEvents(rec.id)).rows.find((r) => r.kind === "hit" && r.e.url.includes("G-SGTM1"));
    return { route: row?.route?.kind, kind: row?.server?.kind, client: row?.server?.client, tags: row?.server?.tags?.map((x) => `${x.tag}:${x.outcome}`), sends: row?.server?.sends?.map((x) => `${x.to} ${x.status}`) };
  });
  // Under a path on the site's own host, the route reads as a gateway; the preview data is the container's all the same.
  assert.deepEqual(g, { route: "gateway", kind: "sgtm", client: "GA4", tags: ["Google Analytics GA4:success"], sends: ["www.google-analytics.com/g/collect 204"] }, "the preview lands under its hit");
  assert.deepEqual((await context.cookies(base)).filter((c) => c.name.startsWith("gtm_")), [], "the browser leaves preview mode when the recording stops");
  assert.deepEqual(errors, [], "no errors in the panel");

  console.log(`ok: ${result.hits.length} hits, ${result.pushes} pushes, ${result.steps.length} steps; findings: ${result.checks.join(", ")}; the reloaded page's goodbye hit was left out; the ai tagging server's trace and the sGTM preview landed under their hits`);
} finally {
  await context?.close();
  server.close();
  await rm(work, { recursive: true, force: true });
}
