// A tag the site's own Content-Security-Policy refuses never becomes a request, so only the page's violation event
// says that it tried. Report-only policies stop nothing and must stay quiet.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { AuditSession } from "../src/browser.js";

const PIXEL = '<!doctype html><script src="https://connect.facebook.net/en_US/fbevents.js"></script><script>fetch("https://region1.google-analytics.com/g/collect?v=2&tid=G-1&cid=1.2&en=page_view", { method: "POST" }).catch(() => {}); fetch("http://127.0.0.1:1/x").catch(() => {});</script>';

async function networkUnder(header) {
  const server = createServer((req, res) => res.writeHead(200, { "content-type": "text/html", [header]: "script-src 'self' 'unsafe-inline'; connect-src 'self'" }).end(PIXEL));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const session = new AuditSession({ viewport: "desktop", site: url, providers: ["ga4", "meta"], blockHits: true });
  await session.start();
  try {
    await session.act({ action: "goto", url });
    await session.page.waitForTimeout(500);
    return session.network.filter((c) => c.csp).map((c) => `${c.provider} ${c.csp}`).sort();
  } finally {
    await session.close();
    server.close();
  }
}

test("a tag the site's security policy refuses is recorded with the directive", async () => {
  assert.deepEqual(await networkUnder("content-security-policy"), ["ga4 connect-src", "meta script-src-elem"]);
});

test("a report-only policy records nothing", async () => {
  assert.deepEqual(await networkUnder("content-security-policy-report-only"), []);
});
