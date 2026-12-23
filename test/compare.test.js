// Two recordings compared by their events, without a file or a browser.
import test from "node:test";
import assert from "node:assert/strict";
import { compareEvents } from "../src/compare.js";

const hit = (name, path, params = {}, extra = {}) => ({ platform: "ga4", id: "G-1", name, params, pageUrl: `https://shop.test${path}`, ...extra });
const run = (hits, paths = []) => ({ hits, steps: paths.map((p) => ({ url: `https://shop.test${p}` })) });

test("an event that stopped is told apart from one whose page was not opened", () => {
  const before = run([hit("page_view", "/"), hit("view_item", "/p/"), hit("purchase", "/thanks")]);
  const diff = compareEvents(before, run([hit("page_view", "/"), hit("sign_up", "/")], ["/", "/p"]));
  assert.deepEqual(diff.gone.map((e) => [e.event, e.visited]), [["view_item", true], ["purchase", false]]);
  assert.deepEqual(diff.added.map((e) => e.event), ["sign_up"]);
});

test("a parameter counts as lost only when every earlier send had it and no later one does", () => {
  const before = run([hit("add_to_cart", "/", { value: "1", currency: "EUR", coupon: "A" }, { items: ["x"] }), hit("add_to_cart", "/", { value: "1", currency: "EUR" }, { items: ["x"] })]);
  const after = run([hit("add_to_cart", "/", { value: "1" }), hit("add_to_cart", "/", {})]);
  assert.deepEqual(compareEvents(before, after).params, [{ platform: "ga4", id: "G-1", event: "add_to_cart", lost: ["currency", "items"] }]);
  assert.deepEqual(compareEvents(before, before), { gone: [], added: [], params: [] });
});
