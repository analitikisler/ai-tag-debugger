// "Explain with AI": the model asked with the person's own API key. The key goes to that service's address and nowhere
// else. The CLI uses the official SDKs (src/providers.js); an extension without a build step cannot load those, so the
// requests are written out here, with the same models by default.
import { explainRequest, explanationsFrom } from "../core/explain.js";
import { groupFindings } from "../core/checks.js";
import { SEVERITIES } from "../core/report-shared.js";
import { analyze } from "./analyze.js";
import { redactRun } from "./run.js";

export const AI_SERVICES = {
  anthropic: { label: "Claude", maker: "Anthropic", host: "api.anthropic.com", model: "claude-opus-5-5", keys: "https://platform.claude.com/settings/keys" },
  openai: { label: "OpenAI", maker: "OpenAI", host: "api.openai.com", model: "gpt-5.5", keys: "https://platform.openai.com/api-keys" },
  gemini: { label: "Gemini", maker: "Google", host: "generativelanguage.googleapis.com", model: "gemini-pro-latest", keys: "https://aistudio.google.com/apikey" },
};

const list = (v) => (Array.isArray(v) ? v : []);

/** How long an answer may take before the request is given up. */
const TIMEOUT_MS = 300_000;

/** A failure the panel has a sentence for: kind is a key of extension.ai.errors in i18n.js, detail what the service said. */
export class AiError extends Error {
  constructor(kind, detail = "") {
    super(detail || kind);
    this.kind = kind;
    const said = String(detail).replace(/\s+/g, " ").trim();
    this.detail = said.length > 200 ? `${said.slice(0, 200).replace(/\s\S*$/, "")}…` : said;
  }
}

/** What a refused request means. The services say "no credit left" and "wrong key" with different statuses. */
function refused(status, body) {
  const error = body?.error ?? body?.[0]?.error ?? {};
  const said = [error.type, error.code, error.status, error.message].filter(Boolean).join(" ");
  const detail = error.message ?? `HTTP ${status}`;
  if (status === 402 || /insufficient_quota|credit balance|billing/i.test(said)) return new AiError("credit", detail);
  if (status === 401 || status === 403 || /api[ _]key not valid|API_KEY_INVALID/i.test(said)) return new AiError("key", detail);
  if (status === 404) return new AiError("model", detail);
  if (status === 413 || /context_length|too long|too large|maximum context/i.test(said)) return new AiError("size", detail);
  if (status === 429 || /rate_limit/i.test(said)) return new AiError("limit", detail);
  if (status >= 500 || /overloaded/i.test(said)) return new AiError("busy", detail);
  return new AiError("other", detail);
}

/** The answer as text from Anthropic's event stream. Streamed because a long answer can outlast an idle connection. */
async function readClaude(response) {
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  let text = "";
  let stop = null;
  for (;;) {
    const { done, value } = await reader.read();
    buffer += value ?? "";
    const lines = buffer.split("\n");
    buffer = done ? "" : lines.pop();
    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      const event = JSON.parse(line.slice(5));
      if (event.type === "error") throw refused(response.status, event);
      if (event.type === "content_block_delta" && event.delta?.type === "text_delta") text += event.delta.text;
      if (event.type === "message_delta") stop = event.delta?.stop_reason ?? stop;
    }
    if (done) break;
  }
  if (stop === "refusal") throw new AiError("refusal");
  if (stop !== "end_turn") throw new AiError("incomplete", stop ?? "");
  return text;
}

const REQUESTS = {
  anthropic: ({ key, model, system, texts, schema }) => ({
    url: "/v1/messages",
    headers: {
      "x-api-key": key,
      "anthropic-version": "2026-10-21",
      // The service answers a browser only with this header: the key is the person's own, kept on their own computer.
      "anthropic-dangerous-direct-browser-access": "true",
      // As in the CLI: if the usual model declines, the service answers with another one in the same request.
      ...(model === AI_SERVICES.anthropic.model ? { "anthropic-beta": "server-side-fallback-2026-07-01" } : {}),
    },
    body: {
      model, max_tokens: 64000, stream: true, system,
      messages: [{ role: "user", content: texts.map((text) => ({ type: "text", text })) }],
      output_config: { format: { type: "json_schema", schema } },
      ...(model === AI_SERVICES.anthropic.model ? { fallbacks: "default" } : {}),
    },
    read: readClaude,
  }),
  openai: ({ key, model, system, texts, schema }) => ({
    url: "/v1/chat/completions",
    headers: { authorization: `Bearer ${key}` },
    body: {
      model,
      messages: [{ role: "system", content: system }, { role: "user", content: texts.join("\n\n") }],
      response_format: { type: "json_schema", json_schema: { name: "result", schema, strict: true } },
    },
    async read(response) {
      const choice = (await response.json()).choices?.[0];
      if (choice?.message?.refusal || choice?.finish_reason === "content_filter") throw new AiError("refusal");
      if (choice?.finish_reason !== "stop") throw new AiError("incomplete", choice?.finish_reason);
      return choice.message.content;
    },
  }),
  gemini: ({ key, model, system, texts, schema }) => ({
    url: `/v1beta/models/${encodeURIComponent(model.replace(/^models\//, ""))}:generateContent`,
    headers: { "x-goog-api-key": key },
    body: {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: texts.map((text) => ({ text })) }],
      generationConfig: { responseMimeType: "application/json", responseJsonSchema: schema },
    },
    async read(response) {
      const reply = await response.json();
      const candidate = reply.candidates?.[0];
      if (reply.promptFeedback?.blockReason || /SAFETY|PROHIBITED|BLOCKLIST|RECITATION/.test(candidate?.finishReason ?? "")) throw new AiError("refusal");
      if (candidate?.finishReason !== "STOP") throw new AiError("incomplete", candidate?.finishReason);
      return (candidate.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? "").join("");
    },
  }),
};

/**
 * One request to the chosen service; the answer as an object. Throws an AiError, or an AbortError when `signal` stops it.
 * @param {{ service: keyof typeof AI_SERVICES, key: string, model?: string, signal?: AbortSignal, fetch?: typeof fetch }} settings
 * @param {{ system: string, texts: string[], schema: object }} request
 */
export async function askModel({ service, key, model, signal, fetch: send = (...args) => fetch(...args) }, request) {
  const { url, headers, body, read } = REQUESTS[service]({ ...request, key, model: model || AI_SERVICES[service].model });
  const text = await call(service, url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) }, read, { send, signal, ms: TIMEOUT_MS });
  try {
    return JSON.parse(text);
  } catch {
    throw new AiError("incomplete");
  }
}

/** One call to a service's own address, with every way it can fail as an AiError. */
async function call(service, url, init, read, { send, signal, ms }) {
  const timeout = AbortSignal.timeout(ms);
  try {
    const response = await send(`https://${AI_SERVICES[service].host}${url}`, {
      ...init,
      // No cookies of a signed-in account go along, and an answer that points elsewhere does not get the key.
      credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", cache: "no-store",
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (!response.ok) throw refused(response.status, await response.json().catch(() => null));
    return await read(response);
  } catch (err) {
    if (err instanceof AiError || signal?.aborted) throw err;
    throw new AiError(timeout.aborted ? "slow" : err instanceof SyntaxError ? "incomplete" : "network", err.message);
  }
}

// ---------- the models to choose from ----------

// The services list everything a key can reach, and only Anthropic says what a model can do. So the ones known not to
// answer this request are left out by name, and a name nobody has heard of yet stays in.
const NOT_GEMINI = /image|banana|tts|transcribe|lyria|robotics|computer-use|embedding|live|audio|omni|antigravity|deep-research|customtools|^aqa/;
const NOT_OPENAI = /^(gpt-3|gpt-4($|-)|o1-(mini|preview)|text-|davinci|babbage|dall-e|sora|whisper|tts)|audio|realtime|image|transcribe|tts|search|instruct|codex|embedding|moderation|deep-research|computer-use|-pro($|-)|chat-latest|^chatgpt/;
const DATED = /-\d{4}-\d{2}-\d{2}$/;
/** "gemini-3.8-flash" → 3.8. Google gives no release date, so the newest is the highest number. */
const versionOf = (id) => Number(/-(\d+(?:\.\d+)?)(?=-|$)/.exec(id)?.[1] ?? 0);
/** Aliases that follow the newest release first, then Gemini by number, then the rest (Gemma). */
const geminiRank = (id) => (id.endsWith("-latest") ? 2 : id.startsWith("gemini") ? 1 : 0);

const LISTS = {
  anthropic: (key) => ({
    url: "/v1/models?limit=1000",
    headers: { "x-api-key": key, "anthropic-version": "2026-10-21", "anthropic-dangerous-direct-browser-access": "true" },
    // A model that cannot write as much as the request allows for refuses it.
    pick: (reply) => list(reply.data).filter((x) => x.capabilities?.structured_outputs?.supported !== false && (x.max_tokens ?? Infinity) >= 64000)
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))).map((x) => ({ id: x.id, label: x.display_name || x.id })),
  }),
  openai: (key) => ({
    url: "/v1/models",
    headers: { authorization: `Bearer ${key}` },
    pick(reply) {
      const all = list(reply.data).filter((x) => !NOT_OPENAI.test(x.id));
      const ids = new Set(all.map((x) => x.id));
      // A dated copy of a model that is listed without its date would only be the same name twice.
      return all.filter((x) => !(DATED.test(x.id) && ids.has(x.id.replace(DATED, "")))).sort((a, b) => b.created - a.created).map((x) => ({ id: x.id, label: x.id }));
    },
  }),
  gemini: (key) => ({
    url: "/v1beta/models?pageSize=1000",
    headers: { "x-goog-api-key": key },
    pick: (reply) => list(reply.models).filter((x) => list(x.supportedGenerationMethods).includes("generateContent")).map((x) => ({ id: x.name.replace(/^models\//, ""), label: x.displayName }))
      .filter((x) => !NOT_GEMINI.test(x.id))
      .sort((a, b) => geminiRank(b.id) - geminiRank(a.id) || versionOf(b.id) - versionOf(a.id) || a.id.localeCompare(b.id)).map((x) => ({ id: x.id, label: x.label || x.id })),
  }),
};

/**
 * The models this key can use right now, newest first, as the service lists them: [{ id, label }]. Asked each time, so
 * a model released after this version of the extension is there too. Only the key is sent.
 * @param {{ service: keyof typeof AI_SERVICES, key: string, fetch?: typeof fetch }} settings
 */
export async function listModels({ service, key, fetch: send = (...args) => fetch(...args) }) {
  const { url, headers, pick } = LISTS[service](key);
  return call(service, url, { method: "GET", headers }, async (response) => pick(await response.json()), { send, ms: 20_000 });
}

// ---------- the recording's findings ----------

// redactRun covers the hits and pushes. A page title in a step's name, a note field, a script error or
// the plan can hold an address or a phone number too.
const EMAIL = /[\w.+%-]+@[\w-]+(?:\.[\w-]+)+/g;
const PHONE = /\+\d[\d ().-]{7,}\d/g; // with its country code: without one it looks like any other number
const line = (v, max = 1000) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/**
 * What the model says about a recording, to keep with it: { summary, items }, each item naming its finding by its own
 * fields (severity, check, platform, event, detail), so it is found again in another language or with another plan.
 * The run is redacted first, and the container stays here: the findings already name the tags that matter.
 * @param {any} run
 * @param {{ plan?: any, gtm?: any, lang?: string, ask: (request: { system: string, texts: string[], schema: object }) => Promise<any> }} opts
 */
export async function explainRecording(run, { plan = null, gtm = null, lang = "en", ask }) {
  const safe = redactRun(run);
  const { findings } = analyze(safe, { plan, gtm, lang });
  const { actionable, request } = explainRequest({ findings, plan: plan ?? { events: [] }, runs: [safe], lang });
  if (!request) return null;
  const value = await ask({ ...request, texts: request.texts.map((t) => t.replace(EMAIL, "[email]").replace(PHONE, "[phone]")) });
  const groups = groupFindings(findings);
  // A service without strict schemas can answer in another shape: only text in the expected places is kept.
  const items = explanationsFrom({ explanations: list(value?.explanations) }, actionable).map((e) => {
    const { severity, check, platform, event, detail } = groups[e.finding];
    return { severity, check, platform, event, detail, impact: line(e.impact), likely_cause: line(e.likely_cause), fix_steps: list(e.fix_steps).map((s) => line(s)).filter(Boolean).slice(0, 12) };
  });
  const s = value?.summary ?? {};
  const summary = {
    headline: line(s.headline),
    points: list(s.points).filter((p) => SEVERITIES.includes(p?.severity) && line(p.text)).slice(0, 12).map((p) => ({ severity: p.severity, text: line(p.text) })),
    also_check: list(s.also_check).map((x) => line(x)).filter(Boolean).slice(0, 12),
  };
  if (!summary.headline && !items.length) throw new AiError("incomplete");
  return { summary, items };
}

const same = (a, b, fields) => fields.every((k) => (a[k] ?? null) === (b[k] ?? null));

/**
 * The stored explanation of a finding, or null. The detail is written in the panel's language and can hold a value that
 * was masked for the model, so without an exact match the check, platform and event decide, when only one item has them.
 */
export function explanationFor(f, explained) {
  const alike = (explained?.items ?? []).filter((x) => same(x, f, ["severity", "check", "platform", "event"]));
  return alike.find((x) => x.detail === f.detail) ?? (alike.length === 1 ? alike[0] : null);
}

/** What reportHtml and captureJson take from a recording whose findings were explained: { ai, explain }, or nothing. */
export const explainedOpts = (explained) => (explained ? { ai: { name: explained.name, model: explained.model }, explain: (findings) => explainedFor(findings, explained) } : {});

/** Stored explanations as the report and capture.json take them: { summary, explanations }, numbered by the grouped findings. */
export function explainedFor(findings, explained) {
  if (!explained) return null;
  const explanations = groupFindings(findings).flatMap((f, finding) => {
    const x = explanationFor(f, explained);
    return x ? [{ finding, impact: x.impact, likely_cause: x.likely_cause, fix_steps: x.fix_steps }] : [];
  });
  return { summary: explained.summary, explanations };
}
