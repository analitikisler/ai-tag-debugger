// A finding as Markdown for an issue tracker or a message. It leaves the extension by the clipboard, so the addresses
// in it are redacted the way the exported files are.
import { redactUrl } from "../core/redact.js";

const line = (label, value) => (value ? `- **${label}:** ${value}` : null);

/**
 * @param {{ title: string, severity: string, text?: string, fix?: string|null, tags?: string[],
 *   page?: string|null, step?: string|null, platform?: string|null, event?: string|null, request?: string|null, when?: string|null }} f
 * @param {Record<string, string>} t the labels, messages(lang).extension.ticket
 */
export function ticketText(f, t) {
  const facts = [
    line(t.severity, f.severity), line(t.platform, [f.platform, f.event].filter(Boolean).join(" · ")), line(t.step, f.step),
    line(t.page, f.page && redactUrl(f.page).url), line(t.when, f.when), line(t.request, f.request && `\`${redactUrl(f.request).url}\``),
  ].filter(Boolean);
  return [
    `## ${f.title}`, f.text, facts.join("\n"),
    f.tags?.length ? `**${t.tags}**\n${f.tags.map((x) => `- ${x}`).join("\n")}` : null,
    f.fix ? `**${t.fix}** ${f.fix}` : null,
  ].filter(Boolean).join("\n\n") + "\n";
}
