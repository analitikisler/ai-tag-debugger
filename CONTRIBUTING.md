# Contributing

`ai-tag-debugger` is a Node CLI and MCP server. There is no build step: the files in `src/` are what runs. This page says how to set up, where things live, and how to add the pieces people most often add. [README.md](README.md) is the user manual; read it first. If you work with a coding agent, [AGENTS.md](AGENTS.md) gives it the same rules in short.

## Setting up

Requires Node 22 or newer (CI tests on 22 and 24).

```bash
git clone https://github.com/analitikisler/ai-tag-debugger.git
cd ai-tag-debugger
npm run setup   # checks Node, runs npm ci, installs Chromium, says whether an AI key is set
npm test        # every test file: node --test test/*.test.js
```

Run one test file with the Node test runner directly:

```bash
node --test test/parsers.test.js
```

The tests need no API key. The end-to-end tests drive a real Chromium against the demo shop with fake model clients: `test/agent.test.js` uses a fake Anthropic client, `test/providers.test.js` fake OpenAI and Gemini clients, and `test/mcp.test.js` an in-memory MCP client. They start `examples/serve.js` themselves on their own ports.

The demo shop has three deliberate tracking bugs. To see a run end to end:

```bash
npm run demo:serve   # one terminal: the shop on http://localhost:4321
npm run demo         # another: a scripted run with no AI model, saved under aitd/localhost/runs/
```

`npm run demo` is `node src/cli.js run --config examples/demo.config.json --scripted --no-ai`. With an API key set, drop `--scripted --no-ai` to let a model browse instead.

There is a dev container in `.devcontainer/devcontainer.json`. Open the repository in VS Code with the Dev Containers extension or in GitHub Codespaces: it runs `npm run setup -- --with-deps`, which also installs Chromium's system libraries, and forwards port 4321 for the demo shop. API keys are not set there; add one as a Codespaces secret or export it in the container's terminal.

## Project layout

One module per concern in `src/`, in the order a run goes through them.

**Plan and journeys**

- `discover.js`: drafts a measurement plan by exploring one page of each type (`discoverPlan`, `TOPICS`, `PAGE_TYPES`).
- `journeys.js`: the ready-made journeys (`JOURNEY_PRESETS`), their expected events, and `journeysFromPlan`, which derives up to `MAX_PLAN_JOURNEYS` journeys from a plan.
- `learn.js`: `learnPlan`, a plan built from the events a site already sends.
- `plan.js` and `plan-html.js`: save a plan folder (`savePlan`) and render its `plan.html`.
- `sheet.js`: plan import and export as `.xlsx` (through the optional `fflate`) or CSV.
- `campaign.js`: the UTM and click-id parameters a run puts on the landing address.
- `schema.js`: the zod schemas a config and a plan are checked against (`validateConfig`, `validatePlan`), with the unknown-key warnings.

**Browse**

- `agent.js`: the agent loop. `SYSTEM_PROMPT`, the `TOOLS` the model calls (`browser_action`, `finish`), `pageView` (the page as the model sees it, wrapped as untrusted data), `runAgentJourney` and `runScriptedJourney`.
- `browser.js`: `AuditSession`, the Playwright session that drives Chromium, records hits, dataLayer pushes, cookies and network calls, answers tracking requests locally and enforces the navigation limits. Also `browserEnv` and `VIEWPORTS`.
- `guard.js`: where the browser may go. `hostScope`, `isPrivateAddress`, `privateHostChecker`, `navigationError`.
- `egress.js`: `startEgressProxy`, the local proxy all browser traffic goes through when private addresses are blocked.
- `providers.js`: the AI providers behind one contract (see [How to add an AI provider](#how-to-add-an-ai-provider)).
- `login.js`: the test account journeys log in with (`loginFromEnv`, `loginScrubber`, which keeps its values out of everything stored) and the sessions `aitd login` saves.
- `pool.js`: `runPool`, which runs journeys and consent scenarios a few at a time, each in its own browser.

**Capture**

- `parsers.js`: turns requests into normalized hits. `VENDORS`, the parsers, `parseTrackingRequest`, `isCollectionEndpoint`, `providerOf`, `vendorOf`, `resolveProviders`.
- `redact.js`: replaces user data sent for ad matching with a marker before anything is stored (`redactUrl`, `redactBody`, `redactParams`, `redactPush`).
- `page-hook.js`: `INIT_SCRIPT`, the script that runs in every page and frame before the site's own and records dataLayer pushes, container loads and iframe messages. The CLI injects it through Playwright, the Chrome extension as a content script.
- `consent.js`: the consent scenarios, one fresh browser per consent choice. `consent-table.js`: the tables the report shows from them.
- `inventory.js`: `buildInventory`, the tag inventory (vendors, party, pages, cookie names).
- `cmp.js`: which consent platform the page runs and how it is set up (`detectCmpInPage`, `cmpFacts`).
- `containers.js`: how each Google container reached the page, and the ones that failed, never ran or loaded twice (`loadSources`, `containerRows`, `containersNotRun`).
- `frames.js`: iframes. Tells an embedded widget's own tracking from the site's (`splitRun`, `widgetSummaries`) and follows the events iframes post to the page (`messageOutcomes`).
- `hit-params.js`: `hitParams`, the parameters a hit's request carried, for the report's hit cards and the MCP `get_hit` tool.
- `gtm.js`: reads a GTM container export to name the tag and trigger behind a hit.

**Check**

- `checks.js`: the deterministic rules. `checkRun` emits findings, `planCheck` sorts planned events into buckets, `summarize` and `groupFindings` shape them for the reports.
- `verify.js`: who fixes a finding (`ownerOf`) and the tools to verify the fix in (`verifyLinks`).
- `changes.js`: the comparison with the site's previous run and plan (`compareRuns`, `comparePlans`, `sinceLastRun`, `routeHints`).
- `metrics.js`: `computeMetrics`, the numbers the reports show: verdict, score, plan coverage, journey funnel, platform parity, consent compliance and conversion integrity (defined in `docs/design/metrics.md`).
- `baseline.js`: accepted findings (`readBaseline`, `applyBaseline`, `writeBaseline`), which are reported but not counted.
- `history.js`: the site's `history.json` index and the trend across its saved runs (`loadHistory`, `trend`, `journeyStability`).

**Explain and report**

- `report.js`: `explainFindings` (the one model call that writes causes and fixes), `renderMarkdown`, `renderCsv`, and the exports every caller imports (`renderHtml`, `VERSION`, `escapeHtml`, `platformLabel`, `verdictHeadline`).
- `report-shared.js`: what the Markdown and HTML renderers share (grouped findings, platform names and order, the verdict sentence), so neither imports the other.
- `html/`: the HTML report. `shell.js` assembles the page (top bar, rail, footer) with one module per section (`summary.js`, `findings.js`, `journeys.js`, `consent.js`, `scope.js`), and `lib.js`, `css.js` and `script.js` hold their helpers, stylesheet and inline script.
- `i18n.js`: every user-visible string, in `LANGUAGES`.
- `glossary.js`: what each request parameter means, for the `?` tips in the Network tab.
- `brand.js`, `cini.js`, `pano.js` and `whitelabel.js`: the embedded logos (written by `node scripts/brand.js` from the Çini kit's `cini/logos/`), the kit's stylesheets, fonts, colour roles and pattern (written by `node scripts/cini.js` from `cini/`; `brand/README.md` says how to update the kit), and the `report` setting (name, logo, color, PDF).
- `brand-css.js`, `sha256.js` and `version.js`: the brand colour's CSS, the report script's CSP hash and the package version, kept apart from Node so the Chrome extension renders the same report.

**After the run**

- `audit.js`: `runAudit`, the whole thing from a config: journeys, checks, explanation, reports, alerts. Shared by the CLI and the MCP `run_audit` tool.
- `workspace.js`: the `aitd/<domain>/plans/<id>` and `runs/<id>` folders, IDs, and `resolvePlan` for `--against`.
- `notify.js`: Slack and email alerts with the "since last run" diff.
- `replay.js`: saved sites, replayed offline to compare a new version of the tool against known findings.
- `ci-output.js`: `junit.xml` and `summary.json` for CI (`renderJunit`, `buildSummary`).
- `doctor.js`: `doctorChecks`, what `aitd doctor` checks before a run.

**Chrome extension** (`extension/`)

- The ai tag debugger Chrome extension, Manifest V3: `worker.js` (the service worker: tracking requests, page loads, cookies), `bridge.js` (the content script that passes the page hook's events on), `panel/` (the side panel), `report/` (the report tab and its sandbox), `lib/run.js` (raw events into the run object `checkRun` reads, and `redactRun` for exports), `lib/analyze.js` (checks and report), `lib/store.js` (IndexedDB) and `lib/body.js` (request bodies).
- It imports the shared modules from `extension/core/`, which `npm run extension` (`scripts/extension.js`) copies from `src/` unchanged; Chrome loads only files inside the extension's folder. `extension/core/` is gitignored. `test/browser-safe.test.js` fails when a module the extension needs imports Node, Playwright or an npm package, so keep `checks.js`, `parsers.js`, `redact.js`, `i18n.js`, `metrics.js` and `html/` free of those.
- To work on it: `npm run extension`, then load `extension/` unpacked at `chrome://extensions` (Developer mode) and reload it there after each change. `npm run test:extension` records a journey on the demo shop in Chromium; `test/extension-run.test.js` covers the pipeline without a browser.

**Entry points**

- `cli.js` and `help.js`: the `aitd` command and its help text.
- `ask.js`: turns a plain sentence into an `aitd` command.
- `mcp.js`: the MCP server over stdio or HTTP.

## How to add a tracking vendor

Everything is in `src/parsers.js`.

1. Write `parseX(url, postData)`. It returns an array of hits, or `null` when the request is not for that vendor. One request can carry several events (a batched GA4 POST does). A hit is `{ platform, name, params, url }` plus, when known, `id` (the tag or pixel id), `eventId` (for deduplication with a server-side copy), `delivery` (`"browser"` or `"server"`), `consent` and `userFields` (the raw user-data fields, so `redact.js` can replace them). Map the vendor's parameter names to the common ones the checks read: `value`, `currency`, `transaction_id`, `items`, `event_id`.
2. Add an entry to `VENDORS`: `{ key, label, hosts, parse }`. `key` is the id users pass to `--platforms` and write in a plan, `label` is the display name, `hosts` is a regex over the request hostname. Add `path` when the tracker has to be told apart by its path on a first-party or shared host (Piwik PRO has no `hosts` at all). Leave `parse` out for a vendor whose requests are only counted, like DoubleClick.
3. Decide what is answered locally. `isCollectionEndpoint` returns true for any request a parser recognizes (except a tag's own script, which a parser names `script_load` and which has to load), so those hits never reach the real account; beacons that are not parsed into hits (remarketing pings and similar) go in `OTHER_BEACONS`.
4. Give it an icon and a place: `PLATFORM_ART` in `src/html/lib.js` holds each platform's icon (a platform without one shows its initials), and `PLATFORM_ORDER` in `src/report-shared.js` sets the order in tables.
5. Tests: a parsing test in `test/parsers.test.js` with a real request URL (and body, if the vendor POSTs), and a case in `test/vendors.test.js`, which also checks that every `VENDORS` entry has a label and that its hosts map back to it through `providerOf`.
6. Docs: the "Platforms:" paragraph and the list under "Choose the platforms to check" in README.md, the same places in README.tr.md, and a CHANGELOG line.

## How to add a check

`checkRun(plan, run, { lang })` in `src/checks.js` returns an array of findings. Each one is:

```js
{ journey, viewport, severity, check, platform, event, step, detail, evidence }
```

`severity` is `broken`, `risk`, `warning`, `info` or `ok`. `check` is a stable snake_case name (`missing_event`, `duplicate`, `before_consent`, …) that the report, `verify.js` and the replay comparison key on. `platform`, `event`, `step` and `evidence` are set when they apply; `detail` is the sentence the report shows and always comes from `messages(lang).detail`.

1. Add the rule to `checkRun`, after the related ones. Report each problem once (the existing checks keep a `Set` of what they already reported).
2. Add the `detail` function to the `detail` block of both `en` and `tr` in `src/i18n.js`. Both languages have every key; a missing one throws at run time.
3. In `src/verify.js`, add the check to `OWNER_BY_CHECK` unless its owner is the default (`gtm`), and extend `verifyLinks` when a tool other than the platform's default ones shows the fix.
4. A check that reports a wrong value on a planned event goes in `WRONG_VALUE_CHECKS` in `checks.js`, so `planCheck` puts the event in the "Wrong values" bucket.
5. Test it in `test/checks.test.js`, which has `plan`, `run()` and `hit()` helpers; assert on `severity:check:event` and, for the detail text, on both languages.
6. Add a row to "What it checks" in README.md (and README.tr.md) and a CHANGELOG line.

## How to add a report language

Copy the `en` block in `src/i18n.js`, translate every string and function, and add it to `LANGUAGES` (`{ en, tr }` today). The CLI help, `--lang`, the config `language` field and the MCP `language` parameter all read their options from `LANGUAGES`, so nothing else needs editing. Set `name` to the language's own name: the agent is told to write its step notes in `messages(lang).name` when the language is not English. `test/checks.test.js` and `test/report.test.js` show how the Turkish strings are tested.

## How to add an AI provider

The contract, from the header of `src/providers.js`: every provider is an object with

```
conversation({ system, tools, firstMessage }) -> { next({ signal }), addToolResults(results), addUserText(text) }
  next({ signal }) returns { toolCalls: [{ id, name, input }], stop: "tool_use" | "end" | "refusal" | "max_tokens" }
json({ system, texts, schema }) -> { value } or { error }
```

`conversation` drives the browsing loop in `agent.js`; `json` is the structured call behind `explainFindings`, `discoverPlan` and `ask.js`. Tools arrive as `{ name, description, schema }` with a JSON Schema; the adapter converts them to the SDK's shape.

1. Write an adapter function like `anthropicProvider`, `openaiProvider` or `geminiProvider`, and wire it in `buildProvider` (or `builtInProvider` for a provider that can go through Cloudflare AI Gateway). Many APIs speak the OpenAI protocol; if yours does, a `PROVIDERS` entry that reuses `openaiProvider` with a base URL is enough, as `vercel` and `cloudflare` do.
2. Add the `PROVIDERS` entry: `{ label, env, defaultModel, cheapModel }`. `env` is the key variable, `cheapModel` is what `--model cheap` picks. Add the key variable to `hasApiKey` and to the detection order in `resolveProviderName`, and to `KEY_VARS` in `scripts/setup.js`, which cannot import `providers.js` and is kept in step by `test/setup.test.js`.
3. Test it in `test/providers.test.js` with a fake client passed as `createProvider({ name, client })`, the way the OpenAI and Gemini tests do: the fake answers the agent's tool calls against the demo shop, so the whole loop runs without a key.
4. Add it to the AI providers table in README.md and README.tr.md, and a CHANGELOG line.

## How to add an MCP tool

Tools are registered in `buildServer` in `src/mcp.js` with `server.registerTool(name, { title, description, inputSchema, annotations }, handler)`. `inputSchema` is a plain object of zod fields with `.describe()` on each; the description is what the chat app's model reads, so say what the tool is for and when to use another one instead. The handler returns `text(...)` or, for an error the model should see, `fail(...)`. Tools that read files or run a config belong inside the `if (opts.allowFiles)` block, so they are not offered over HTTP. Add the tool to the list `test/mcp.test.js` asserts in its first test, test it through the in-memory client there, and add a row to the tools table in README.md and README.tr.md.

## Conventions

- Plain ESM JavaScript, Node 22+, no build step, no TypeScript. Dependencies are the official SDKs, Playwright (pinned to an exact version, which README's install commands repeat), zod and the MCP SDK; a new one needs a reason.
- Tests use `node:test` and `node:assert/strict`. A new test file starts with a one-line comment saying what it covers, as most existing ones do.
- Comments explain why, not what. A regex or a workaround gets a line saying which site or SDK behavior it exists for.
- Every user-visible string goes through `src/i18n.js`, in every language in `LANGUAGES`.
- Every option is documented in README's tables: "All options" for flags, the config table for config fields, the MCP tools table for tool parameters. README.tr.md gets the same change.
- Every user-visible change gets a CHANGELOG line under the version it ships in. Entries are one sentence each, in the README's voice.
- `src/version.js` must say the same version as `package.json`; `test/server-json.test.js` fails otherwise. The Chrome extension has its own version in `extension/manifest.json`.
- `server.json` must say the same version as `package.json`, in `version` and in `packages[0].version`, and its description must stay within 100 characters; `test/server-json.test.js` fails otherwise.
- The published package ships `npm-shrinkwrap.json`: `npm pack` and `npm publish` write it from `package-lock.json` without the development-only packages (`scripts/shrinkwrap.js`, run as `prepack`) and remove it afterwards, so every install from npm gets the tested dependency tree. Keep `package-lock.json` current and never commit a shrinkwrap: in the repository npm would prefer it and leave out the development tools. `test/shrinkwrap.test.js` checks both.
- The Claude plugin in `plugin/` pins the same version: `version` in `plugin/.claude-plugin/plugin.json` and the package in `plugin/.mcp.json` (`@analitikisler/ai-tag-debugger@<version>`; the plugin directory refuses an unpinned `npx` launcher). `test/plugin.test.js` fails otherwise. Check the plugin with `claude plugin validate plugin --profile directory --strict` and the marketplace with `claude plugin validate . --strict`.
- Commit messages are one imperative sentence saying what changed for the user.

## Releasing

1. Bump `version` in `package.json` (and `package-lock.json` through `npm install`), `src/version.js`, both version fields in `server.json`, the plugin's `version` and pinned package in `plugin/.claude-plugin/plugin.json` and `plugin/.mcp.json`, and the pinned version in the examples (`ATD_VERSION` in both `examples/github-actions/` workflows, the `npm install` line in `examples/cron/run-audit.sh`).
2. Add the `## x.y.z (date)` section at the top of CHANGELOG.md with the lines collected for it. Update the version in the Playwright install commands (README, `examples/cron/run-audit.sh`) if Playwright changed.
3. Run `npm test`, then merge to `main` with a commit such as `Release 0.16.0`.
4. `.github/workflows/publish.yml` runs on every push to `main` that touches `package.json` (or by hand from the Actions tab). Its `check` job looks the version up on npm and stops if it is already there; otherwise `test` runs `npm ci`, installs Chromium and runs `npm test` on Node 22, and `publish` publishes with npm trusted publishing (OIDC, no stored token) from the `npm` environment with `npm publish --access public`.
5. The MCP Registry is updated by hand: once the version is on npm, run `.github/workflows/publish-mcp-registry.yml` from the Actions tab. It checks that `server.json`'s package version exists on npm, then signs in to the registry with GitHub OIDC and publishes `server.json` as it is on `main`. The workflow installs a fixed `mcp-publisher` release and checks its checksum; to move to a newer one, change `MCP_PUBLISHER_VERSION` and `MCP_PUBLISHER_SHA256` in the workflow.
6. The Claude plugin directory picks up the new plugin version from `main` once it is pushed, after its automated checks. A version that runs a pinned `npx` package is held for a reviewer before it goes live, and the listing keeps serving the previous version until then.
