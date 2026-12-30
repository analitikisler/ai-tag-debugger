// Which of the models a service lists can do this tool's work, newest first. Shared by the CLI, the MCP server and the
// Chrome extension, so all three offer the same choice. The list itself is always the service's own, asked for when it
// is needed: a model released after this version is in it too.
//
// Only Anthropic says what a model can do. For the others, the ones known not to answer are left out by name, and a
// name nobody has heard of yet stays in.

const NOT_GEMINI = /image|banana|tts|transcribe|lyria|robotics|computer-use|embedding|live|audio|omni|antigravity|deep-research|customtools|^aqa/;
const NOT_OPENAI = /^(gpt-3|gpt-4($|-)|o1-(mini|preview)|text-|davinci|babbage|dall-e|sora|whisper|tts)|audio|realtime|image|transcribe|tts|search|instruct|codex|embedding|moderation|deep-research|computer-use|-pro($|-)|chat-latest|^chatgpt/;
/** OpenAI's models from before reasoning_effort, which refuse a request that has it. */
const NO_EFFORT = /^gpt-4/;
const DATED = /-\d{4}-\d{2}-\d{2}$/;

/** "gemini-3.8-flash" → 3.8. Google gives no release date, so the newest is the highest number. */
const versionOf = (id) => Number(/-(\d+(?:\.\d+)?)(?=-|$)/.exec(id)?.[1] ?? 0);
/** Aliases that follow the newest release first, then Gemini by number, then the rest (Gemma). */
const geminiRank = (id) => (id.endsWith("-latest") ? 2 : id.startsWith("gemini") ? 1 : 0);

const PICK = {
  anthropic: (all, { effort }) => all
    // A model that cannot write as much as a request allows for refuses it.
    .filter((x) => x.capabilities?.structured_outputs?.supported !== false && (x.max_tokens ?? Infinity) >= 64000 && !(effort && x.capabilities?.effort?.supported === false))
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
    .map((x) => ({ id: x.id, label: x.display_name || x.id })),
  openai(all, { effort }) {
    const usable = all.filter((x) => !NOT_OPENAI.test(x.id) && !(effort && NO_EFFORT.test(x.id)));
    const ids = new Set(usable.map((x) => x.id));
    // A dated copy of a model that is listed without its date would only be the same name twice.
    return usable.filter((x) => !(DATED.test(x.id) && ids.has(x.id.replace(DATED, "")))).sort((a, b) => b.created - a.created).map((x) => ({ id: x.id, label: x.id }));
  },
  gemini: (all) => all
    // The API and Google's SDK name this field differently.
    .filter((x) => (x.supportedGenerationMethods ?? x.supportedActions ?? []).includes("generateContent"))
    .map((x) => ({ id: x.name.replace(/^models\//, ""), label: x.displayName }))
    .filter((x) => !NOT_GEMINI.test(x.id))
    .sort((a, b) => geminiRank(b.id) - geminiRank(a.id) || versionOf(b.id) - versionOf(a.id) || a.id.localeCompare(b.id))
    .map((x) => ({ id: x.id, label: x.label || x.id })),
};

/**
 * @param {string} service a PROVIDERS key (src/providers.js); one without rules of its own keeps every language model
 * @param {any[]} listed the models as the service lists them
 * @param {{ effort?: boolean }} [opts] effort: the requests set a reasoning effort, so leave out models that refuse one
 * @returns {{ id: string, label: string }[]}
 */
export function usableModels(service, listed, { effort = false } = {}) {
  const all = Array.isArray(listed) ? listed : [];
  if (PICK[service]) return PICK[service](all, { effort });
  return all.filter((x) => x?.id && (!x.type || x.type === "language")).map((x) => ({ id: x.id, label: x.name || x.id }));
}
