// The OpenAI and Gemini adapters, driven with fake clients against the demo shop.
import { freePort } from "./helpers/free-port.js";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { runJourney } from "../src/agent.js";
import { createProvider, resolveProviderName, gatewayOptions, aiStatus, listModels, modelLines } from "../src/providers.js";

const PORT = await freePort();
let server;
before(async () => {
  server = spawn(process.execPath, ["examples/serve.js"], { env: { ...process.env, PORT: String(PORT) }, stdio: "pipe" });
  await new Promise((resolve) => server.stdout.once("data", resolve));
});
after(() => server.kill());

const refIn = (text, pattern) => {
  const line = text.split("\n").find((l) => /^\[\d+\]/.test(l) && pattern.test(l));
  return line ? Number(line.match(/^\[(\d+)\]/)[1]) : null;
};

const STEPS = [
  { name: "browser_action", match: /Accept all/, args: { action: "click", reason: "Accept cookies", accepts_consent: true } },
  { name: "browser_action", match: /Add to cart|product\.html/, args: { action: "click", reason: "Open a product" } },
  { name: "finish", args: { success: true, note: "Done." } },
];

test("provider is picked from the API key that is set", () => {
  assert.equal(resolveProviderName(undefined, { OPENAI_API_KEY: "x" }), "openai");
  assert.equal(resolveProviderName(undefined, { GEMINI_API_KEY: "x" }), "gemini");
  assert.equal(resolveProviderName(undefined, { ANTHROPIC_API_KEY: "x", OPENAI_API_KEY: "x" }), "anthropic");
  assert.equal(resolveProviderName("gemini", { ANTHROPIC_API_KEY: "x" }), "gemini");
  assert.throws(() => resolveProviderName("llama", {}), /Unknown provider/);
});

test("createProvider explains what to set when no key is found and no provider is named", async () => {
  await assert.rejects(createProvider({}, {}), /No AI provider key found.*ANTHROPIC_API_KEY.*--no-ai/);
  await assert.rejects(createProvider({ model: "claude-haiku-5-5" }, { SOME_OTHER_KEY: "x" }), /No AI provider key found/);
  // A named provider is left to its SDK, which may find credentials elsewhere.
  assert.ok(await createProvider({ name: "anthropic" }, {}));
  assert.ok(await createProvider({}, { ANTHROPIC_AUTH_TOKEN: "x" }));
});

test("OpenAI: the agent loop runs through function calls and tool messages", async () => {
  let i = 0;
  const requests = [];
  const client = {
    chat: {
      completions: {
        create: async (params) => {
          requests.push(structuredClone(params));
          const last = params.messages.at(-1).content;
          const step = STEPS[i++];
          const args = step.match ? { ...step.args, ref: refIn(last, step.match) } : step.args;
          return { choices: [{ finish_reason: "tool_calls", message: { role: "assistant", content: null, tool_calls: [{ id: `call_${i}`, type: "function", function: { name: step.name, arguments: JSON.stringify(args) } }] } }] };
        },
      },
    },
  };
  const provider = await createProvider({ name: "openai", client });
  const run = await runJourney({ site: `http://localhost:${PORT}` }, { id: "j", goal: "Open a product." }, "desktop", { provider });
  assert.equal(run.completed, true);
  assert.equal(run.consentStep, 2);
  assert.equal(requests[0].model, "gpt-5.5");
  assert.equal(requests[0].messages[0].role, "system");
  assert.deepEqual(requests[0].tools.map((t) => t.function.name), ["browser_action", "finish"]);
  assert.equal(requests[1].messages.at(-1).role, "tool");
  assert.equal(requests[1].messages.at(-1).tool_call_id, "call_1");
});

test("Gemini: the agent loop runs through functionCall and functionResponse parts", async () => {
  let i = 0;
  const requests = [];
  const client = {
    models: {
      generateContent: async (params) => {
        requests.push(structuredClone(params));
        const lastParts = params.contents.at(-1).parts;
        const last = lastParts.map((p) => p.text ?? p.functionResponse?.response?.output ?? "").join("\n");
        const step = STEPS[i++];
        const args = step.match ? { ...step.args, ref: refIn(last, step.match) } : step.args;
        return { candidates: [{ finishReason: "STOP", content: { role: "model", parts: [{ functionCall: { name: step.name, args } }] } }] };
      },
    },
  };
  const provider = await createProvider({ name: "gemini", client });
  const run = await runJourney({ site: `http://localhost:${PORT}` }, { id: "j", goal: "Open a product." }, "mobile", { provider });
  assert.equal(run.completed, true);
  assert.equal(requests[0].model, "gemini-pro-latest");
  assert.deepEqual(requests[0].config.tools[0].functionDeclarations.map((f) => f.name), ["browser_action", "finish"]);
  assert.equal(requests[1].contents.at(-1).parts[0].functionResponse.name, "browser_action");
});

test("structured JSON output works on every provider", async () => {
  const schema = { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"], additionalProperties: false };
  const openai = await createProvider({
    name: "openai",
    client: { chat: { completions: { create: async (p) => (assert.equal(p.response_format.json_schema.strict, true), { choices: [{ finish_reason: "stop", message: { content: '{"ok":true}' } }] }) } } },
  });
  const gemini = await createProvider({
    name: "gemini",
    client: { models: { generateContent: async (p) => (assert.equal(p.config.responseMimeType, "application/json"), { text: '{"ok":true}' }) } },
  });
  for (const provider of [openai, gemini]) {
    assert.deepEqual(await provider.json({ system: "s", texts: ["t"], schema }), { value: { ok: true } });
  }
});

test("openai-compatible: the real OpenAI SDK talks to a custom base URL, and JSON falls back when strict schemas are refused", async () => {
  const { createServer } = await import("node:http");
  const bodies = [];
  let call = 0;
  const api = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString());
    bodies.push({ url: req.url, auth: req.headers.authorization, body });
    const reply = (obj, status = 200) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(obj));
    if (body.response_format?.type === "json_schema") return reply({ error: { message: "response_format json_schema is not supported" } }, 400);
    if (body.response_format?.type === "json_object") {
      return reply({ id: "x", object: "chat.completion", choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: '```json\n{"ok": true}\n```' } }] });
    }
    const step = STEPS[call++];
    const last = body.messages.at(-1).content;
    const args = step.match ? { ...step.args, ref: refIn(last, step.match) } : step.args;
    reply({ id: "x", object: "chat.completion", choices: [{ index: 0, finish_reason: "tool_calls", message: { role: "assistant", content: null, tool_calls: [{ id: `c${call}`, type: "function", function: { name: step.name, arguments: JSON.stringify(args) } }] } }] });
  });
  await new Promise((r) => api.listen(0, "127.0.0.1", r));
  const baseUrl = `http://127.0.0.1:${api.address().port}/v1`;
  try {
    assert.equal(resolveProviderName(undefined, { OPENAI_COMPATIBLE_BASE_URL: baseUrl, ANTHROPIC_API_KEY: "x" }), "openai-compatible");
    await assert.rejects(createProvider({ name: "openai-compatible" }, {}), /needs the API address/);
    await assert.rejects(createProvider({ baseUrl }, {}), /needs a model id/);

    const provider = await createProvider({ baseUrl, model: "kimi-test" }, { OPENAI_COMPATIBLE_API_KEY: "sk-test" });
    assert.match(provider.name, /^openai-compatible \(127\.0\.0\.1:\d+\)$/);
    const run = await runJourney({ site: `http://localhost:${PORT}` }, { id: "j", goal: "Open a product." }, "desktop", { provider });
    assert.equal(run.completed, true);
    assert.equal(bodies[0].url, "/v1/chat/completions");
    assert.equal(bodies[0].auth, "Bearer sk-test");
    assert.equal(bodies[0].body.model, "kimi-test");
    assert.equal(bodies[0].body.reasoning_effort, undefined, "compatible APIs get no reasoning_effort");

    const schema = { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"], additionalProperties: false };
    assert.deepEqual(await provider.json({ system: "s", texts: ["t"], schema }), { value: { ok: true } });
    assert.match(bodies.at(-1).body.messages[0].content, /matches this JSON Schema/);
  } finally {
    api.close();
  }
});

test("AI_GATEWAY_URL routes each provider through Cloudflare AI Gateway", () => {
  const env = { AI_GATEWAY_URL: "https://gateway.ai.cloudflare.com/v1/acc/default/" };
  assert.deepEqual(gatewayOptions("anthropic", env), { baseURL: "https://gateway.ai.cloudflare.com/v1/acc/default/anthropic" });
  assert.equal(gatewayOptions("openai", env).baseURL, "https://gateway.ai.cloudflare.com/v1/acc/default/openai");
  assert.equal(gatewayOptions("gemini", env).baseURL, "https://gateway.ai.cloudflare.com/v1/acc/default/google-ai-studio");
  assert.deepEqual(gatewayOptions("gemini", { ...env, AI_GATEWAY_TOKEN: "t" }).defaultHeaders, { "cf-aig-authorization": "Bearer t" });
  assert.deepEqual(gatewayOptions("openai-compatible", env), {});
  assert.deepEqual(gatewayOptions("anthropic", {}), {});
});

test("a provider built with AI_GATEWAY_URL says it goes through the gateway", async () => {
  const env = { ANTHROPIC_API_KEY: "k", AI_GATEWAY_URL: "https://gateway.ai.cloudflare.com/v1/acc/default" };
  assert.equal((await createProvider({}, env)).via, "Cloudflare AI Gateway");
  assert.equal((await createProvider({}, { ANTHROPIC_API_KEY: "k" })).via, undefined);
});

test("AI_GATEWAY_API_KEY picks Vercel AI Gateway with a provider/model id", async () => {
  const env = { AI_GATEWAY_API_KEY: "v", ANTHROPIC_API_KEY: "k" };
  assert.equal(resolveProviderName(undefined, env), "vercel");
  const provider = await createProvider({}, env);
  assert.equal(provider.name, "vercel");
  assert.equal(provider.model, "anthropic/claude-opus-5.5");
});

test("aiStatus says which AI a run would use and which other keys are set", () => {
  assert.match(aiStatus({}, {}), /^AI: no key set/);
  assert.equal(aiStatus({}, { ANTHROPIC_API_KEY: "k" }), "AI: anthropic (claude-opus-5-5)");
  assert.equal(
    aiStatus({}, { ANTHROPIC_API_KEY: "k", GEMINI_API_KEY: "g", AI_GATEWAY_URL: "https://gateway.ai.cloudflare.com/v1/a/default" }),
    "AI: anthropic (claude-opus-5-5) via Cloudflare AI Gateway · also set: gemini (pick with --provider)",
  );
  assert.equal(aiStatus({ name: "gemini" }, { ANTHROPIC_API_KEY: "k", GEMINI_API_KEY: "g" }), "AI: gemini (gemini-pro-latest) · also set: anthropic (pick with --provider)");
});

test("--model cheap picks each provider's small CI model", async () => {
  const env = { ANTHROPIC_API_KEY: "k" };
  assert.equal((await createProvider({ model: "cheap" }, env)).model, "claude-haiku-5-5");
  assert.equal((await createProvider({ name: "vercel", model: "cheap" }, { AI_GATEWAY_API_KEY: "v" })).model, "anthropic/claude-haiku-5.5");
  assert.equal(aiStatus({ model: "cheap" }, env), "AI: anthropic (claude-haiku-5-5)");
});

test("Cloudflare Workers AI is picked from its token and account id", async () => {
  const env = { CLOUDFLARE_API_TOKEN: "t", CLOUDFLARE_ACCOUNT_ID: "acc" };
  assert.equal(resolveProviderName(undefined, env), "cloudflare");
  const provider = await createProvider({}, env);
  assert.equal(provider.name, "cloudflare");
  assert.equal(provider.model, "@cf/meta/llama-3.3-70b-instruct-fp8-fast");
  assert.equal(aiStatus({}, env), "AI: cloudflare (@cf/meta/llama-3.3-70b-instruct-fp8-fast)");
  assert.equal(resolveProviderName(undefined, { CLOUDFLARE_API_TOKEN: "t" }), "anthropic");
  await assert.rejects(createProvider({ name: "cloudflare" }, { CLOUDFLARE_API_TOKEN: "t" }), /CLOUDFLARE_ACCOUNT_ID/);
});

test("--model cheap with an openai-compatible API uses the configured model, never the word cheap", async () => {
  const env = { OPENAI_COMPATIBLE_BASE_URL: "http://localhost:11434/v1", OPENAI_COMPATIBLE_MODEL: "llama3" };
  assert.equal((await createProvider({ model: "cheap" }, env)).model, "llama3");
  assert.equal(aiStatus({ model: "cheap" }, env), "AI: openai-compatible (llama3)");
  await assert.rejects(createProvider({ model: "cheap" }, { OPENAI_COMPATIBLE_BASE_URL: "http://x/v1" }), /needs a model id/);
});

test("listModels asks the provider itself and keeps the models a run can use", async () => {
  const pages = (rows, seen) => ({ models: { list: async (...args) => (seen.push(args), (async function* () { yield* rows; })()) } });
  const seen = [];
  const can = (effort) => ({ structured_outputs: { supported: true }, effort: { supported: effort } });
  const claude = await listModels({ name: "anthropic", client: pages([
    { id: "claude-a", display_name: "Claude A", created_at: "2026-01-01T00:00:00Z", max_tokens: 64000, capabilities: can(true) },
    { id: "claude-b", display_name: "Claude B", created_at: "2027-01-01T00:00:00Z", max_tokens: 64000, capabilities: can(true) },
    { id: "claude-no-effort", display_name: "Claude C", created_at: "2027-01-01T00:00:00Z", max_tokens: 64000, capabilities: can(false) },
  ], seen) }, {});
  assert.deepEqual(claude.models.map((m) => m.id), ["claude-b", "claude-a"], "newest first, and none that refuses an effort");
  assert.equal(seen[0][0].limit, 1000);
  const openai = await listModels({ name: "openai", client: pages([{ id: "gpt-4o", created: 1 }, { id: "gpt-9-new", created: 3 }, { id: "gpt-image-2", created: 4 }], seen) }, {});
  assert.deepEqual(openai.models.map((m) => m.id), ["gpt-9-new"]);
  const gemini = await listModels({ name: "gemini", client: pages([{ name: "models/gemini-pro-latest", displayName: "Gemini Pro Latest", supportedActions: ["generateContent"] }, { name: "models/gemini-4-live", supportedActions: ["bidiGenerateContent"] }], seen) }, {});
  assert.deepEqual(gemini.models, [{ id: "gemini-pro-latest", label: "Gemini Pro Latest" }]);
  assert.match(modelLines(gemini).join("\n"), /gemini-pro-latest {2}Gemini Pro Latest {2}\(used unless you name another\)[\s\S]*"cheap" stands for gemini-flash-latest/);
  const vercel = await listModels({ name: "vercel", client: pages([{ id: "a/chat", type: "language" }, { id: "a/embed", type: "embedding" }], seen) }, {});
  assert.deepEqual(vercel.models.map((m) => m.id), ["a/chat"]);
  await assert.rejects(listModels({ name: "cloudflare", client: {} }, {}), /does not list its models/);
  await assert.rejects(listModels({}, {}), { code: "NO_API_KEY" });
});
