import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { browserEnv, installBrowser, launchChromium } from "./browser.js";
import { KIT_COLORS } from "./cini.js";

const LOGO_TYPES = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".svg": "image/svg+xml" };
const MAX_LOGO_BYTES = 512 * 1024;
const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/**
 * Reads the "report" setting: { name?, logo?, color?, pdf? }. A logo file is embedded as a data URI, so the
 * report stays one file. Relative paths are read from the config file's folder.
 * @returns {Promise<{ name: string | null, logo: string | null, color: string | null, pdf: boolean } | null>} null when nothing is set
 */
export async function loadReportBrand(report, baseDir = process.cwd()) {
  if (report === undefined || report === null) return null;
  if (typeof report !== "object" || Array.isArray(report)) throw new Error('"report" must be an object, e.g. { "name": "Acme", "logo": "logo.png", "color": "#0a7d5a", "pdf": true }.');
  const { name = null, logo = null, color = null, pdf = false } = report;
  if (name !== null && (typeof name !== "string" || name.length > 80)) throw new Error('"report.name" must be a short text.');
  if (color !== null && (typeof color !== "string" || !HEX.test(color))) throw new Error('"report.color" must be a hex color like "#0a7d5a".');
  if (typeof pdf !== "boolean") throw new Error('"report.pdf" must be true or false.');
  let dataUri = null;
  if (logo !== null) {
    if (typeof logo !== "string") throw new Error('"report.logo" must be a file path.');
    const full = path.resolve(baseDir, logo);
    const type = LOGO_TYPES[path.extname(full).toLowerCase()];
    if (!type) throw new Error(`"report.logo" must be a ${Object.keys(LOGO_TYPES).join(", ")} file.`);
    let bytes;
    try { bytes = await readFile(full); } catch (err) { throw new Error(`Could not read the report logo ${full}: ${err.message}`); }
    if (bytes.length > MAX_LOGO_BYTES) throw new Error(`"report.logo" is ${Math.round(bytes.length / 1024)} KB; keep it under ${MAX_LOGO_BYTES / 1024} KB.`);
    dataUri = `data:${type};base64,${bytes.toString("base64")}`;
  }
  if (!name && !dataUri && !color && !pdf) return null;
  return { name: name || null, logo: dataUri, color: color ? normalizeHex(color) : null, pdf };
}

function normalizeHex(hex) {
  const h = hex.slice(1);
  return `#${(h.length === 3 ? [...h].map((c) => c + c).join("") : h).toLowerCase()}`;
}

// The colour maths live in brand-css.js, which the HTML report and the Chrome extension load without Playwright.
export { brandCss, brandTokens, contrast } from "./brand-css.js";

// A forwarded PDF loses its file name, so every page carries the document title and the page number (Chromium fills the spans).
// It is a separate page that sees neither the report's CSS nor its fonts, so it takes the kit's muted colour from tokens.json.
const PDF_FOOTER = `<div style="width:100%;font:9px system-ui,sans-serif;color:${KIT_COLORS.light.muted};padding:0 10mm;display:flex;justify-content:space-between"><span class="title"></span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`;

/** Prints an HTML report to a PDF with Chromium. The print styles stack every tab and open every details, so the PDF holds the whole report. */
export async function writePdf(htmlPath, pdfPath) {
  const launch = { headless: true, env: browserEnv() };
  let browser;
  try {
    browser = await launchChromium(launch);
  } catch (err) {
    if (!/Executable doesn't exist|playwright install/i.test(String(err?.message))) throw err;
    await installBrowser();
    browser = await launchChromium(launch);
  }
  try {
    // JavaScript is off: the report needs none, and the page is only ever our own file.
    const context = await browser.newContext({ javaScriptEnabled: false, colorScheme: "light" });
    const page = await context.newPage();
    // pathToFileURL escapes #, ? and % in folder names, which a hand-built file:// address would read as a fragment or query.
    await page.goto(pathToFileURL(path.resolve(htmlPath)).href);
    await page.emulateMedia({ media: "print", colorScheme: "light" });
    await page.pdf({ path: pdfPath, format: "A4", printBackground: true, displayHeaderFooter: true, headerTemplate: "<span></span>", footerTemplate: PDF_FOOTER, margin: { top: "14mm", bottom: "16mm", left: "10mm", right: "10mm" } });
  } finally {
    await browser.close();
  }
}
