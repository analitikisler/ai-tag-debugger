# ai-tag-debugger

An open-source Node CLI and MCP server that QA-tests a website's analytics and ad tracking. An AI model (or a scripted replay) drives a real browser through a journey with Playwright; the tool records every tracking hit and dataLayer push, checks them against a measurement plan with deterministic rules, and writes an HTML, Markdown and CSV report in English or Turkish. This file is for coding agents working on the repository. README.md is the user manual and CONTRIBUTING.md the contributor guide; read them before changing behavior.

## Pipeline

1. Plan and journeys: `src/discover.js` drafts a plan, `src/journeys.js` holds the ready-made journeys, `src/learn.js` learns one from a first run, `src/sheet.js` imports and exports it.
2. Browse: `src/agent.js` runs the model loop through `src/providers.js` (`src/models.js` picks the usable ones from a provider's own model list, for the extension too); `src/browser.js` (`AuditSession`) drives Chromium within the limits of `src/guard.js` and `src/egress.js`; `src/login.js` holds the test account and saved sessions, `src/pool.js` runs journeys side by side, and `src/schema.js` checks configs and plans.
3. Capture: `src/parsers.js` turns requests into hits, `src/redact.js` strips user data, `src/consent.js` and `src/inventory.js` add consent scenarios and the tag inventory, `src/gtm.js` reads a container export and `src/gtm-published.js` a published one, `src/cmp.js` names the consent platform, `src/tcf.js` reads what the visitor allowed through the IAB framework, `src/identity.js` reads who the cookies say the visitor is, `src/containers.js` and `src/frames.js` follow Google containers and iframes, and `src/hit-params.js` gives a hit's request parameters.
4. Check: `src/checks.js` emits findings with no model call; `src/verify.js` adds owners and verify links; `src/changes.js` compares with the previous run, through `src/compare.js`, which the extension shares; `src/metrics.js` computes the verdict, score and coverage, `src/baseline.js` applies accepted findings and `src/history.js` keeps the trend.
5. Explain and report: `src/explain.js` holds what the model is asked (shared with the extension), `src/report.js` asks it for causes and fixes and renders the Markdown report, `src/csv.js` the timeline CSV; `src/html/` renders the HTML report (`shell.js` assembles the page, one module per section, `css.js` and `script.js` hold the stylesheet and the hashed script), all with strings from `src/i18n.js` through `src/report-shared.js`.
6. The ai tag debugger Chrome extension (`extension/`) records a tab the user browses by hand and runs the same checks and report in the browser: `worker.js` and `bridge.js` capture, `lib/run.js` builds the run, `lib/analyze.js` checks and renders, `lib/ai.js` asks an AI service with the user's own key when they press Explain with AI. It imports the shared modules from `extension/core/`, which `scripts/extension.js` copies from `src/` (gitignored).
7. After the run: `src/audit.js` ties it together, `src/workspace.js` places the folders, `src/notify.js` sends alerts, `src/replay.js` replays saved sites, `src/ci-output.js` writes `junit.xml` and `summary.json`, and `src/doctor.js` checks the setup. Entry points are `src/cli.js`, `src/ask.js` and `src/mcp.js`.

## Commands

```bash
npm run setup                     # npm ci + Chromium
npm test                          # all tests, no API key needed (fake model clients)
node --test test/checks.test.js   # one test file
npm run demo:serve                # demo shop on http://localhost:4321
npm run demo                      # scripted, no-AI run against it, saved under aitd/localhost/runs/
npm run extension                 # copy the shared code into extension/core/ before loading extension/ unpacked
npm run test:extension            # the extension end to end in Chromium against the demo shop
```

## Conventions

- Plain ESM JavaScript on Node 22+. No build step, no TypeScript, no transpiling.
- Tests use `node:test` and `node:assert/strict`; one file per concern in `test/`.
- Comments say why something is there, not what the code does.
- All user-visible strings live in `src/i18n.js` and exist in every language in `LANGUAGES` (`en` and `tr`).
- Every new flag, config field or MCP parameter gets a row in README's tables, and every user-visible change gets a line in CHANGELOG.md.
- `src/version.js` carries the same version as `package.json`, so shared modules can name it without reading a file.
- The modules the extension shares (everything `scripts/extension.js` lists from `EXTENSION_ROOTS`) import only other modules in `src/`: no `node:*`, Playwright or npm packages. `test/browser-safe.test.js` enforces it.
- Colours, fonts, logos and the Pano pattern come from the Çini kit in `cini/`, copied unchanged from its build (`brand/README.md`). The report's CSS names kit roles only, never a colour value; after copying the kit again, run `node scripts/cini.js` (it writes `src/cini.js` and `src/pano.js`) and `node scripts/brand.js`.
- `server.json` carries the same version as `package.json` in two places; `test/server-json.test.js` enforces it. The Claude plugin in `plugin/` does too: `version` in `plugin/.claude-plugin/plugin.json` and the pinned `npx` package in `plugin/.mcp.json`, enforced by `test/plugin.test.js`.
- The published package ships an `npm-shrinkwrap.json` that `prepack` writes from `package-lock.json` without development packages (`scripts/shrinkwrap.js`); never commit one.
- Commit messages are one imperative sentence about what changed for the user.

## Do not

- Add a dependency without discussing it first. The project ships the official AI SDKs, Playwright, zod and the MCP SDK, and `fflate` as an optional one.
- Introduce TypeScript, a bundler or any build step.
- Skip, weaken or delete a test to make a change pass. Fix the code or the test's expectation with a reason.
- Edit README.tr.md without making the same change in README.md, or the other way round.
- Put a user-facing string in a module other than `src/i18n.js`, or in one language only.
- Loosen the navigation limits, redaction or the HTTP server's checks (see SECURITY.md).

## Where things live

Plans and runs go under `aitd/` in the working directory unless `--data-dir` says otherwise (`DEFAULT_DATA_DIR` in `src/workspace.js`):

```
aitd/
  example.com/                  domainOf(site): the host without www.
    plans/2026-10-16_0900/      measurement-plan.json, plan.html, plan.xlsx after an export
    runs/2026-10-16_0912/       report.html, report.md, timeline.csv, capture.json, steps.json,
                                junit.xml, summary.json, plan-check.json with --against,
                                report.pdf with pdf: true
    history.json                a small index of the saved runs, rebuilt from capture.json when missing
```

IDs are local time, `YYYY-MM-DD_HHMM`, with seconds added when the minute is taken (`newId`). Folders are never overwritten. `resolvePlan` turns `latest`, `first`, a plan ID or a path into a plan file. The MCP server writes reports to `~/ai-tag-debugger-reports` unless `--reports` is given. `aitd/`, `reports/` and `saved/` are gitignored.
