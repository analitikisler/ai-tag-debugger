#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { chmod, mkdir } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { loadConfig, readJson, runAudit } from "./audit.js";
import { LANGUAGES, messages } from "./i18n.js";
import { helpText } from "./help.js";
import { validatePlan } from "./schema.js";
import { replaySavedSite, writeSavedSteps } from "./replay.js";
import { readBaseline, writeBaseline } from "./baseline.js";
import { savePlan } from "./plan.js";
import { DEFAULT_DATA_DIR, domainOf, listPlanIds, resolvePlan } from "./workspace.js";
import { resolveSessionFile, sessionFileFor } from "./login.js";
import { commandText, intentToArgs, isSentence, needsWhatToTest, translate } from "./ask.js";

const VERSION = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;

/**
 * `aitd login`: opens the site in a visible browser for the user to log in by hand (a CAPTCHA, two-factor login or
 * single sign-on are fine), then saves the session (cookies and storage) for runs to start from with --session saved.
 * The file holds a live login, so only its owner may read it.
 */
async function saveLoginSession(values) {
  if (!values.site) throw new Error("login needs --site <url>: aitd login --site https://www.example.com");
  try {
    new URL(values.site);
  } catch {
    throw new Error(`"${values.site}" is not a full URL. Use e.g. https://www.example.com`);
  }
  const file = path.resolve(values.save ?? sessionFileFor(values.site, values["data-dir"] ?? DEFAULT_DATA_DIR));
  const { AuditSession } = await import("./browser.js");
  const session = new AuditSession({ viewport: "desktop", site: values.site, allowedHosts: values["allow-host"], headless: false, login: null, ...(values["allow-private-network"] ? { blockPrivate: false } : {}) });
  await session.start();
  try {
    // Without this, an address that doesn't open would be "logged in to" on the browser's error page and saved empty.
    const error = await session.act({ action: "goto", url: values.site });
    if (error) throw new Error(`Could not open ${values.site}: ${error}`);
    console.log("Log in to the site in the browser window. When you are logged in, come back here and press Enter (Ctrl+C cancels).");
    console.log(`The browser stays on ${session.scope.hosts.join(", ")}; for a login on another host (single sign-on), add --allow-host <host>.`);
    await new Promise((resolve) => {
      process.stdin.resume();
      process.stdin.once("data", () => {
        process.stdin.pause();
        resolve();
      });
    });
    await mkdir(path.dirname(file), { recursive: true });
    await session.context.storageState({ path: file });
    await chmod(file, 0o600);
    console.log(`Saved the logged-in session to ${file}. It holds a live login: keep it private.`);
    console.log(`Start a run from it with: aitd run --site ${values.site} --session ${values.save ? file : "saved"} --journey <id>`);
  } finally {
    await session.close();
  }
}

async function main(args = process.argv.slice(2)) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      config: { type: "string" },
      site: { type: "string" },
      goal: { type: "string", multiple: true },
      events: { type: "string", multiple: true },
      "max-steps": { type: "string" },
      out: { type: "string" },
      journey: { type: "string", multiple: true },
      viewport: { type: "string", multiple: true },
      concurrency: { type: "string" },
      platforms: { type: "string", multiple: true },
      providers: { type: "string", multiple: true },
      "allow-host": { type: "string", multiple: true },
      session: { type: "string" },
      connect: { type: "string" },
      save: { type: "string" },
      "allow-private-network": { type: "boolean", default: false },
      "allow-live": { type: "boolean", default: false },
      "allow-plan": { type: "boolean", default: false },
      scripted: { type: "boolean", default: false },
      "no-ai": { type: "boolean", default: false },
      provider: { type: "string" },
      model: { type: "string" },
      "base-url": { type: "string" },
      lang: { type: "string" },
      "fail-on": { type: "string", default: "broken" },
      baseline: { type: "string" },
      "update-baseline": { type: "boolean", default: false },
      headed: { type: "boolean", default: false },
      "no-branding": { type: "boolean", default: false },
      "keep-bodies": { type: "boolean", default: false },
      http: { type: "boolean", default: false },
      port: { type: "string" },
      host: { type: "string" },
      token: { type: "string" },
      reports: { type: "string" },
      "public-url": { type: "string" },
      "save-site": { type: "string" },
      "save-steps": { type: "string" },
      update: { type: "boolean", default: false },
      "data-dir": { type: "string" },
      against: { type: "string" },
      from: { type: "string" },
      topic: { type: "string" },
      format: { type: "string" },
      limit: { type: "string" },
      json: { type: "boolean", default: false },
      force: { type: "boolean", default: false },
      yes: { type: "boolean", short: "y", default: false },
      help: { type: "boolean", short: "h", default: false },
      version: { type: "boolean", short: "v", default: false },
    },
  });
  const command = positionals[0];
  if (values.version) {
    console.log(VERSION);
    return;
  }

  if (isSentence(positionals) && !values.help) {
    const next = await fromSentence(positionals[0], values, args);
    if (next) await main(next);
    return;
  }
  if (command === "mcp" && !values.help) {
    const { startMcp } = await import("./mcp.js");
    await startMcp({ ai: { name: values.provider, model: values.model, baseUrl: values["base-url"] }, http: values.http, port: values.port ? Number(values.port) : undefined, host: values.host, token: values.token ?? (process.env.AITD_MCP_TOKEN || undefined), reportsDir: values.reports, publicUrl: values["public-url"], allowPrivateNetwork: values["allow-private-network"], allowLive: values["allow-live"], allowPlan: values["allow-plan"], dataDir: values["data-dir"] });
    return;
  }
  if (command === "login" && !values.help) {
    await saveLoginSession(values);
    return;
  }
  if (command === "replay" && !values.help) {
    const dirs = positionals.slice(1);
    if (!dirs.length) throw new Error("replay needs the folder of at least one site saved with --save-site.");
    let changed = false;
    for (const dir of dirs) {
      // With several sites, each gets a folder of its own under --out.
      const outDir = values.out ? (dirs.length === 1 ? values.out : path.join(values.out, path.basename(path.resolve(dir)))) : undefined;
      const r = await replaySavedSite(dir, { update: values.update, outDir }).catch((err) => {
        console.log(`✗ ${dir}: could not replay: ${err.message.split("\n")[0]}`);
        changed = true;
        return null;
      });
      if (!r) continue;
      const same = !r.missing.length && !r.extra.length;
      changed ||= !same;
      console.log(`${same ? "✓" : values.update ? "↻" : "✗"} ${r.site} (${dir}): ${same ? "same findings" : `${r.extra.length} new, ${r.missing.length} gone${values.update ? ", saved as expected" : ""}`}`);
      for (const k of r.extra) console.log(`    + ${k}`);
      for (const k of r.missing) console.log(`    - ${k}`);
      for (const note of r.incomplete) console.log(`    ! ${note}`);
      for (const note of r.foundByText) console.log(`    ~ ${note}`);
      for (const report of r.reportPaths) console.log(`    report: ${path.relative(process.cwd(), report).startsWith("..") ? report : path.relative(process.cwd(), report)}`);
    }
    if (changed && !values.update) process.exitCode = 1;
    return;
  }
  // plan.html is written in the language asked for; checked here so a typo stops before the site is explored.
  if (command === "plan" && values.lang !== undefined && !LANGUAGES[values.lang]) throw new Error(`--lang must be one of ${Object.keys(LANGUAGES).join(", ")}.`);
  if (command === "plan" && positionals[1] === "list" && !values.help) {
    if (!values.site) throw new Error("plan list needs --site <url>: aitd plan list --site https://www.example.com");
    const ids = await listPlanIds(values["data-dir"] ?? DEFAULT_DATA_DIR, values.site);
    if (!ids.length) throw new Error(`No plan yet for ${domainOf(values.site)}. Draft one with: aitd plan --site ${values.site}`);
    for (const id of ids) console.log(id);
    return;
  }
  if (command === "plan" && !values.help && ["import", "export"].includes(positionals[1])) {
    await planSheet(positionals[1], positionals[2], values);
    return;
  }
  if (command === "plan" && !values.help) {
    if (values.from) throw new Error("--from was removed. Draft a plan with: aitd plan --site <url>");
    if (values.out) throw new Error("plan --out was removed. Plans are saved in aitd/<domain>/plans/<id>/; use --data-dir <dir> to keep them elsewhere.");
    if (values.force) throw new Error("--force was removed. Each plan is saved in a new folder, so nothing is replaced.");
    if (!values.site) throw new Error("plan needs --site <url>: aitd plan --site https://www.example.com");
    if (values.topic !== undefined) (await import("./discover.js")).checkTopic(values.topic);
    const dataDir = values["data-dir"] ?? DEFAULT_DATA_DIR;
    domainOf(values.site); // Checked before the browser starts.
    const maxSteps = values["max-steps"] ? Number(values["max-steps"]) : undefined;
    if (maxSteps !== undefined && !(Number.isInteger(maxSteps) && maxSteps > 0)) throw new Error("--max-steps must be a positive whole number.");
    const { createProvider } = await import("./providers.js");
    const { discoverPlan } = await import("./discover.js");
    const provider = await createProvider({ name: values.provider, model: values.model, baseUrl: values["base-url"] });
    console.log(`Exploring ${values.site} to draft its measurement plan…`);
    const { plan } = await discoverPlan({ site: values.site, topic: values.topic, provider, maxSteps, headed: values.headed, allowedHosts: values["allow-host"], connect: values.connect, log: console.log, ...(values["allow-private-network"] ? { blockPrivate: false } : {}) });
    const { id, dir } = await savePlan(plan, { dataDir, site: values.site, branding: !values["no-branding"], lang: values.lang });
    const custom = plan.events.filter((e) => e.custom).length;
    const rel = path.relative(process.cwd(), dir);
    console.log(`✓ Saved plan ${id}: ${plan.events.length} events (${custom} custom) and ${plan.user_properties.length} user properties in ${rel.startsWith("..") ? dir : rel}`);
    return;
  }
  if (command === "models" && !values.help) {
    const { listModels, modelLines } = await import("./providers.js");
    for (const line of modelLines(await listModels({ name: values.provider, model: values.model, baseUrl: values["base-url"] }))) console.log(line);
    console.log("Use one with --model <id>, or \"model\" in the config.");
    return;
  }
  if (command === "history" && !values.help) {
    await showHistory(values);
    return;
  }
  if (command === "doctor" && !values.help) {
    const { doctorChecks } = await import("./doctor.js");
    const checks = await doctorChecks({ site: values.site, dataDir: values["data-dir"] });
    for (const c of checks) console.log(`${c.ok ? "✓" : "✗"} ${c.text}`);
    // Only a check an audit cannot run without fails the command; a missing AI key is advice.
    if (checks.some((c) => c.hard && !c.ok)) process.exitCode = 1;
    return;
  }
  if (values.help || command !== "run" || (!values.config && !values.site && !values.against)) {
    console.log(helpText(command));
    process.exit(values.help ? 0 : 2);
  }
  if (values["no-ai"]) values.scripted = true; // Without an AI model the journeys can only replay fixed steps.
  if (values.providers?.length) console.log("--providers is now --platforms.");
  const platforms = [...(values.platforms ?? []), ...(values.providers ?? [])];
  const levels = ["broken", "risk", "warning"];
  const failOn = values["fail-on"];
  if (failOn !== "never" && !levels.includes(failOn)) throw new Error(`--fail-on must be one of ${levels.join(", ")}, never.`);

  const loaded = values.config ? await loadConfig(values.config) : { config: {}, plan: null, gtmContainer: null };
  if (values.site) loaded.config = { ...loaded.config, site: values.site };
  if (!values.against && !values.journey?.length && !values.goal?.length && !loaded.config.journeys?.length) {
    throw new Error('Nothing to test. Add --against latest, --journey <id> or --goal "<text>".');
  }
  let against = null;
  if (values.against) {
    if (loaded.config.site) {
      try {
        new URL(loaded.config.site);
      } catch {
        throw new Error(`"${loaded.config.site}" is not a full URL. Use e.g. https://www.example.com`);
      }
    }
    against = await resolvePlan(values.against, { dataDir: values["data-dir"] ?? DEFAULT_DATA_DIR, site: loaded.config.site });
    const plan = await readJson(against.file);
    if (!Array.isArray(plan?.events)) throw new Error(`${against.file} is not a plan: it needs an "events" list.`);
    // loadConfig checked the config's own plan; the one --against names replaces it and gets the same check.
    for (const w of validatePlan(plan, { file: against.file }).warnings) console.log(w);
    if (!loaded.config.site) {
      if (!plan.site) throw new Error(`${against.file} has no "site". Add --site <url>.`);
      loaded.config = { ...loaded.config, site: plan.site };
    }
    loaded.plan = plan;
    // Checked just above with its file name, so runAudit doesn't print the same warnings again.
    loaded.planValidated = true;
  }
  if (values["keep-bodies"]) loaded.config = { ...loaded.config, keep_bodies: true };
  if (values["allow-host"]?.length) loaded.config = { ...loaded.config, allowed_hosts: [...(loaded.config.allowed_hosts ?? []), ...values["allow-host"]] };
  // A public site is audited with private network addresses closed to its pages; this keeps them open.
  if (values["allow-private-network"]) loaded.config = { ...loaded.config, allow_private_network: true };
  // Your own Chrome, started with a debugging port: every journey runs in a fresh window of it.
  if (values.connect) loaded.config = { ...loaded.config, connect: values.connect };
  // A session saved with `aitd login` ("saved") or a file: every journey starts logged in.
  const sessionArg = values.session ?? loaded.config.session_file;
  if (sessionArg) loaded.config = { ...loaded.config, session_file: resolveSessionFile(sessionArg, { site: loaded.config.site, dataDir: values["data-dir"] ?? DEFAULT_DATA_DIR }) };
  try {
    new URL(loaded.config.site);
  } catch {
    throw new Error(`"${loaded.config.site}" is not a full URL. Use e.g. https://www.example.com`);
  }
  const maxSteps = values["max-steps"] ? Number(values["max-steps"]) : undefined;
  if (maxSteps !== undefined && !(Number.isInteger(maxSteps) && maxSteps > 0)) throw new Error("--max-steps must be a positive whole number.");
  // run --out is the old way to say where a run is written; it still works, and --data-dir is what the docs name.
  if (values.out) console.log("Note: run --out is the old option. Runs are saved in aitd/<domain>/runs/<id>/; use --data-dir <dir> to keep them elsewhere.");
  const baselineFile = values.baseline ?? loaded.baselineFile ?? null;
  if (values["update-baseline"] && !baselineFile) throw new Error('--update-baseline needs --baseline <file> or "baseline" in the config.');
  // A baseline that doesn't exist yet is fine when this run writes it.
  const baseline = baselineFile
    ? await readBaseline(baselineFile).catch((err) => {
        if (values["update-baseline"] && err.code === "ENOENT") return null;
        throw err;
      })
    : null;
  // A baseline written for another site matches nothing of this one, so say so, but let the run go on.
  if (baseline?.site && baseline.site !== loaded.config.site) console.log(`Warning: the baseline ${baselineFile} was written for ${baseline.site}, not ${loaded.config.site}. Its entries may not match this site.`);
  const result = await runAudit({
    ...loaded,
    journeys: values.journey,
    goals: values.goal,
    events: (values.events ?? []).flatMap((e) => e.split(",")).map((e) => e.trim()).filter(Boolean),
    maxSteps,
    viewports: values.viewport,
    concurrency: values.concurrency,
    providers: platforms.length ? platforms.flatMap((p) => p.split(",")) : undefined,
    scripted: values.scripted,
    ai: !values["no-ai"],
    provider: values.provider,
    model: values.model,
    baseUrl: values["base-url"],
    lang: values.lang,
    headed: values.headed,
    branding: values["no-branding"] ? false : undefined,
    outDir: values.out,
    dataDir: values["data-dir"],
    saveSite: values["save-site"],
    against,
    failOn,
    baseline,
    log: (msg) => console.log(msg),
  });

  const m = messages(result.lang);
  console.log(`\n${m.ui.counts(result.counts)}`);
  if (result.baseline) console.log(m.ui.run.baseline(result.baseline.accepted, baselineFile, result.baseline.partial, result.baseline.stale.length));
  if (result.verdict) console.log(m.ui.cli.verdict(result.verdict.statusText, result.verdict.headline, result.verdict.score));
  // The trend needs two saved runs; with one there is nothing to say yet.
  if (result.trend?.runs >= 2) {
    const { historySummaryLines } = await import("./history.js");
    for (const line of historySummaryLines(result.trend, result.lang, result.stability ?? []).slice(0, 3)) console.log(line);
  }
  const shown = (p) => (path.relative(process.cwd(), p).startsWith("..") ? p : path.relative(process.cwd(), p));
  console.log(m.ui.run.report(shown(result.reportPath)));
  console.log(m.ui.run.summary(shown(result.summaryPath)));
  if (values["update-baseline"]) {
    const n = await writeBaseline(baselineFile, { site: loaded.config.site, findings: result.findings });
    console.log(m.ui.run.baselineWritten(baselineFile, n));
  }

  // A site whose config already carries a plan has one; the offer is for a site with none.
  if (!against && !values.out && !loaded.plan) await offerLearnedPlan(result, loaded.config.site, values);

  if (failOn !== "never") {
    const threshold = levels.indexOf(failOn);
    if (levels.slice(0, threshold + 1).some((l) => result.counts[l] > 0)) process.exitCode = 1;
    // junit.xml fails a journey that did not finish and the verdict says Fail, so the exit code does too.
    if (result.runs.some((r) => r.completed === false)) process.exitCode = 1;
  }
  if (result.saveError) process.exitCode = 1;
  if (values["save-steps"]) {
    try {
      const { saved, skipped } = await writeSavedSteps(values["save-steps"], { site: loaded.config.site, plan: result.plan, journeys: result.journeys, runs: result.runs });
      if (saved.length) console.log(m.ui.run.stepsSaved(saved.join(", "), values["save-steps"], `aitd run --config ${values["save-steps"]} --scripted --no-ai`));
      if (skipped.length) console.log(m.ui.run.noStepsToSave(skipped.join(", ")));
    } catch (err) {
      console.log(m.ui.run.stepsSaveFailed(values["save-steps"], err.message));
      process.exitCode = 1;
    }
  }
}

// aitd history --site <url>: the trend of the site's saved runs as a small table, the text sparkline and the summary lines.
async function showHistory(values) {
  if (!values.site) throw new Error("history needs --site <url>: aitd history --site https://www.example.com");
  const limit = values.limit ? Number(values.limit) : 30;
  if (!(Number.isInteger(limit) && limit > 0)) throw new Error("--limit must be a positive whole number.");
  const lang = values.lang ?? "en";
  const m = messages(lang);
  domainOf(values.site);
  const { findingTimeline, historySummaryLines, journeyStability, loadHistory, sparkline, trend } = await import("./history.js");
  const history = await loadHistory(values["data-dir"] ?? DEFAULT_DATA_DIR, values.site, { limit });
  const t = trend(history);
  const stability = journeyStability(history);
  if (values.json) {
    console.log(JSON.stringify({ site: values.site, runs: history.length, trend: t, timeline: findingTimeline(history), stability }, null, 2));
    return;
  }
  if (!history.length) {
    console.log(m.ui.history.noRuns);
    return;
  }
  const cols = [m.ui.cli.runCol, m.severity.broken, m.severity.risk, m.severity.warning, m.ui.cli.scoreCol, m.ui.cli.completeCol];
  const rows = t.series.map((p) => [p.id, p.broken, p.risk, p.warning, p.score, p.complete ? m.ui.md.yes : m.ui.md.no].map(String));
  const widths = cols.map((c, i) => Math.max(c.length, ...rows.map((r) => r[i].length)));
  const line = (cells) => cells.map((c, i) => (i ? c.padStart(widths[i]) : c.padEnd(widths[i]))).join("  ");
  console.log(line(cols));
  for (const r of rows) console.log(line(r));
  console.log("");
  const s = m.ui.history;
  if (t.runs >= 2) console.log(s.sparkline(sparkline(t), s.direction[t.direction], t.runs, t.first.slice(0, 10), t.last.slice(0, 10)));
  for (const l of historySummaryLines(t, lang, stability)) console.log(l);
}

// The first run of a site with no plan: offer what it already tracks as its plan.
async function offerLearnedPlan(result, site, values) {
  const dataDir = values["data-dir"] ?? DEFAULT_DATA_DIR;
  if ((await listPlanIds(dataDir, site).catch(() => [])).length) return;
  const { learnPlan } = await import("./learn.js");
  const plan = learnPlan(site, result.runs);
  if (!plan) return;
  const t = messages(result.lang).ui.run;
  console.log(`\n${t.noPlanYet(plan.events.length, plan.events.map((e) => `${e.platform}:${e.name}`).join(", "))}`);
  let save = values.yes;
  // Enter, yes, or evet where the question is asked in Turkish.
  if (!save && process.stdin.isTTY) save = ["", "y", "yes", "e", "evet"].includes((await ask(t.savePlanQuestion)).toLowerCase());
  if (!save) {
    if (!process.stdin.isTTY && !values.yes) console.log(t.addYes(site));
    return;
  }
  const { id, dir } = await savePlan(plan, { dataDir, site, branding: !values["no-branding"], lang: result.lang });
  const rel = path.relative(process.cwd(), dir);
  console.log(`✓ ${t.planSaved(id, rel.startsWith("..") ? dir : rel)}`);
}

// aitd "check my GA tags": shows the matching command and runs it once confirmed.
async function fromSentence(sentence, values, extra) {
  const { createProvider } = await import("./providers.js");
  const provider = await createProvider({ name: values.provider, model: values.model, baseUrl: values["base-url"] }).catch((err) => {
    if (err.code === "NO_API_KEY") return null;
    throw err;
  });
  let { intent } = await translate(sentence, { provider });
  let r = intentToArgs(intent);
  if (r.question) {
    const answer = (await ask(`${r.question} `)).toLowerCase();
    if (!["plan", "run"].includes(answer)) throw new Error('Answer "plan" or "run", or type the command, e.g. aitd run --help.');
    r = intentToArgs({ ...intent, action: answer });
    intent = { ...intent, action: answer };
  }
  if (r.unsupported) throw new Error(r.unsupported);
  let args = r.args;
  // "--against latest", the only form a sentence turns into, is looked up by site; only a plan file the user named can supply one.
  const needsSite = !values.site && !args.includes("--site") && (args[0] === "plan" || !values.against);
  if (needsSite) {
    const site = await ask("Which site? (e.g. https://www.example.com) ");
    if (!site) throw new Error("A site is needed. Add it to the sentence or pass --site <url>.");
    r = intentToArgs({ ...intent, site });
    args = r.args;
  }
  if (needsWhatToTest(args)) args = await whatToTest(args, values);
  // Options typed next to the sentence (--site, --provider, --headed…) carry over.
  args = [...args, ...extra.filter((a) => a !== sentence && a !== "-y" && a !== "--yes")];
  console.log(commandText(args));
  if (!values.yes) {
    const answer = (await ask("Run this? (Y/n) ")).toLowerCase();
    if (answer && !["y", "yes"].includes(answer)) return null;
  }
  return args;
}

// A run needs something to test: suggest the site's latest plan, else ask for a goal.
async function whatToTest(args, values) {
  const site = values.site ?? args[args.indexOf("--site") + 1];
  const hasPlan = (await listPlanIds(values["data-dir"] ?? DEFAULT_DATA_DIR, site).catch(() => [])).length > 0;
  if (hasPlan) {
    const answer = values.yes ? "" : (await ask("Check against the latest plan? (Y/n) ")).toLowerCase();
    if (!answer || ["y", "yes"].includes(answer)) return [...args, "--against", "latest"];
  } else if (values.yes) {
    throw new Error('Nothing to test yet. Say what to check, e.g. aitd "check my GA tags on the contact form", or draft a plan first.');
  }
  const goal = await ask("What should I check, e.g. the contact form? ");
  if (!goal) throw new Error('Nothing to test. Say what to check, e.g. aitd "check my GA tags on the contact form".');
  return [...args, "--goal", goal];
}

async function ask(question) {
  const { createInterface } = await import("node:readline/promises");
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question(question)).trim();
  } finally {
    rl.close();
  }
}

async function planSheet(action, arg, values) {
  const dataDir = values["data-dir"] ?? DEFAULT_DATA_DIR;
  const shown = (p) => {
    const rel = path.relative(process.cwd(), p);
    return rel.startsWith("..") ? p : rel;
  };
  const { readPlanSheet, writePlanSheet } = await import("./sheet.js");
  if (action === "import") {
    if (!arg) throw new Error("plan import needs a file: aitd plan import plan.xlsx --site https://www.example.com");
    if (!values.site) throw new Error(`plan import needs --site <url>: aitd plan import ${arg} --site https://www.example.com`);
    domainOf(values.site);
    const { plan, warnings } = await readPlanSheet(arg, { site: values.site });
    for (const w of warnings) console.log(`Warning: ${w}`);
    // A sheet has no place for the plan's own settings, so a site that turned Consent Mode checks off keeps them off.
    const previous = await resolvePlan("latest", { dataDir, site: values.site }).then((found) => readJson(found.file)).catch(() => null);
    if (previous?.consent_mode === false) plan.consent_mode = false;
    const { id, dir } = await savePlan(plan, { dataDir, site: values.site, branding: !values["no-branding"], lang: values.lang });
    console.log(`✓ Imported plan ${id}: ${plan.events.length} events and ${plan.user_properties.length} user properties in ${shown(dir)}`);
    return;
  }
  if (!arg) throw new Error("plan export needs a plan: aitd plan export latest --site https://www.example.com");
  const format = (values.format ?? "xlsx").toLowerCase();
  if (!["xlsx", "csv"].includes(format)) throw new Error(`--format must be xlsx or csv (found "${values.format}").`);
  const { file } = await resolvePlan(arg, { dataDir, site: values.site });
  const plan = JSON.parse(readFileSync(file, "utf8"));
  const written = await writePlanSheet(plan, path.dirname(file), { format });
  console.log(`✓ Exported the plan to ${written.map(shown).join(" and ")}. Edit it, then save it as a new plan with: aitd plan import ${shown(written[0])} --site ${values.site ?? plan.site ?? "<url>"}`);
}

main().catch((err) => {
  console.error(`Error: ${err.message}`);
  process.exit(2);
});
