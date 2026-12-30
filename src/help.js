import { LANGUAGES } from "./i18n.js";
import { AI_KEY_HELP, aiStatus } from "./providers.js";
import { JOURNEY_PRESETS } from "./journeys.js";

const journeys = Object.keys(JOURNEY_PRESETS).join(", ");

const MAIN = `aitd: an open-source AI agent that QA-tests your analytics and ad tracking.

Usage: aitd <command> [options]

Commands:
  plan     Draft a measurement plan: what should be tracked
  run      Audit what a site actually sends, and compare it to a plan
  replay   Re-check saved sites offline, without AI
  mcp      Start the MCP server for Claude, ChatGPT and other chat apps
  models   List the AI models your key can use right now
  login    Log in to a site by hand once and save the session for runs to start from
  doctor   Check that Node, Chromium, an AI key and the data folder are ready
  history  Show how a site's saved runs trend: counts, open problems, flapping, journeys

Examples:
  aitd plan --site https://example.com
  aitd run --site https://example.com --against latest
  aitd run --site https://example.com --journey purchase
  aitd "check my GA tags on example.com"    (shows the command first; -y skips the question)

Run "aitd <command> --help" for that command's options.   -h, --help   -v, --version`;

const RUN = `Usage: aitd run --site <url> (--against <plan> | --journey <id> | --goal "<text>")

Audit what a site actually sends while an AI agent walks its journeys. Needs an AI key
(${AI_KEY_HELP}) unless --no-ai. Each run is saved in
aitd/<domain>/runs/<id>/ and its report says what changed since the site's previous run.

What to test (at least one):
  --against <plan>     Check against a plan: latest, first, a plan ID or a plan file or folder
  --journey <id>       A ready-made journey: ${journeys} (repeatable)
  --goal "<text>"      A journey in plain language (repeatable)

Options:
  --site <url>         The site to audit
  --config <file>      Take the site and journeys from a config file
  --events <names>     Only check these events, e.g. purchase,add_to_cart
  --lang <code>        Report language: ${Object.keys(LANGUAGES).join(" or ")}
  --headed             Show the browser window
  --session <file>     Start logged in: saved (the session aitd login saved) or a session file
  --connect <url>      Run in your own Chrome, started with a debugging port (http://127.0.0.1:9222)
  --allow-private-network   Let a public site's pages reach localhost and private addresses
  --fail-on <level>    Exit 1 at this level: broken (default), risk, warning, never
  --baseline <file>    Known findings to accept; they don't count toward --fail-on
  --update-baseline    Write the baseline file after the run (creates it)

AI:  --provider <name>   --model <id|cheap>   (default: whichever API key is set; "aitd models" lists them)

Advanced:
  --max-steps <n>   --platforms <list>   --viewport <name>   --concurrency <n>   --data-dir <dir>
  --scripted   --no-ai   --save-site <dir>   --save-steps <file>   (see the README)
  --scripted replays each journey's fixed steps; a journey without any repeats the steps
  of its last completed run, which every run saves in its folder as steps.json.`;

const PLAN = `Usage: aitd plan --site <url>
       aitd plan list --site <url>
       aitd plan import <file> --site <url>
       aitd plan export <plan> --site <url>

Draft a measurement plan: what should be tracked. The AI explores one page of each type
and proposes events, parameters and user properties. Plans are saved in
aitd/<domain>/plans/<id>/. Needs an AI key (${AI_KEY_HELP}).

Commands:
  (none)               Draft a new plan from the site
  list                 List the site's plan IDs, oldest first
  import <file>        Save a plan from a spreadsheet (xlsx or csv) as a new plan
  export <plan>        Write a plan to a spreadsheet to edit; <plan> is latest, first, an ID or a path

Options:
  --site <url>         The site (required)
  --topic <name>       Only plan one kind of event: custom-events, ecommerce, forms or consent
  --headed             Show the browser window
  --connect <url>      Explore in your own Chrome, started with a debugging port
  --allow-private-network   Let a public site's pages reach localhost and private addresses

AI:  --provider <name>   --model <id|cheap>   (default: whichever API key is set)

Advanced:
  --max-steps <n>   --data-dir <dir>   --format <xlsx|csv>   (see the README)`;

const REPLAY = `Usage: aitd replay <dir>... [--update]

Audit sites saved with "aitd run --save-site <dir>" again, offline and without AI, and
list findings that changed. Exits with code 1 when any did.

Options:
  --update             Make this replay's findings the expected ones (check the changes first)

Advanced:
  --out <dir>          Where to write the reports (default: <dir>/last-replay)`;

const MCP = `Usage: aitd mcp [--http] [--port <n>]

Start the MCP server for Claude, ChatGPT, Gemini and other chat apps. It talks over
stdio unless you pass --http.

Options:
  --http               Serve over Streamable HTTP, for apps that connect to a URL
  --port <n>           HTTP port (default 8787)

Advanced:
  --host <addr>        HTTP host (default 127.0.0.1)
  --token <secret>     Secret URL path segment, at least 16 characters (default: AITD_MCP_TOKEN, else random)
  --allow-private-network   Let audits open localhost and private addresses (a local server already
                            does for a site that is itself local or private)
  --allow-live              Over HTTP, let start_audit send live (tracking requests reach the real accounts)
  --allow-plan              Over HTTP, offer make_plan (it spends the AI provider key set on this computer)
  --provider <name>    --model <id|cheap>   The AI make_plan and run_audit use (default: whichever API key is set)
  --reports <dir>      Where finished audits write reports (default: ~/ai-tag-debugger-reports)
  --data-dir <dir>     Where saved plans, runs and login sessions are read and plans are saved (default: aitd)
  --public-url <url>   The HTTPS address of your tunnel or host, so audits can link to reports`;

const LOGIN = `Usage: aitd login --site <url> [--save <file>] [--allow-host <host>] [--data-dir <dir>]

Open the site in a browser window, log in by hand (a CAPTCHA, a code sent to your phone or
single sign-on are fine), then press Enter in the terminal: the logged-in session (cookies and
storage) is saved to aitd/<domain>/session.json. Runs start from it with --session saved.
The file holds a live login: keep it private, and save it again when the login expires.

For journeys that can log in by themselves, set a test account instead:
AITD_LOGIN_EMAIL (or AITD_LOGIN_USERNAME), AITD_LOGIN_PASSWORD and AITD_LOGIN_SITE, the
site the account belongs to. The model sees only the placeholders {{login.email}} and
{{login.password}}; the browser types the real values, on that site only.

Options:
  --site <url>         The site to log in to (required)
  --save <file>        Where to save the session (default: aitd/<domain>/session.json)
  --allow-host <host>  Another host the login passes through, such as a single sign-on page (repeatable)
  --allow-private-network   Let a public site's pages reach localhost and private addresses
  --data-dir <dir>     The folder plans and runs are saved in (default: aitd)`;

const MODELS = `Usage: aitd models [--provider <name>] [--base-url <url>]

List the AI models your key can use right now, newest first. The list comes from the provider
each time, so new models are in it without an update. Only the key is sent. Image, voice and
other models that cannot do this work are left out. Needs an AI key
(${AI_KEY_HELP}).

Options:
  --provider <name>    anthropic, openai, gemini, vercel or openai-compatible (default: whichever API key is set)
  --base-url <url>     The address of an OpenAI-compatible API

Use one with: aitd run --model <id>, aitd plan --model <id> or aitd mcp --model <id>`;

const DOCTOR = `Usage: aitd doctor [--site <url>] [--data-dir <dir>]

Check that this machine can run an audit: the Node version, Playwright's Chromium, whether
an AI provider key is set, and that the data folder is writable. Exits with code 1 when a
check an audit needs fails. A missing AI key is only reported: --no-ai and replay work without one.

Options:
  --site <url>         Also check that the site is an http(s) address whose host resolves (nothing is fetched)
  --data-dir <dir>     The folder plans and runs are saved in (default: aitd)`;

const HISTORY = `Usage: aitd history --site <url> [--limit <n>] [--json] [--data-dir <dir>]

Show the trend of a site's saved runs: one row per run with its problem counts and score, a
text sparkline, the problems open longest, the ones that come and go, and the journeys that do
not finish every time. Reads the runs in aitd/<domain>/runs/ and its history.json; no browser,
no AI, nothing is changed.

Options:
  --site <url>         The site (required)
  --limit <n>          How many of the newest runs to read (default 30)
  --json               Print the trend, the finding timeline and the journey stability as JSON
  --lang <code>        Language of the lines: ${Object.keys(LANGUAGES).join(" or ")}
  --data-dir <dir>     The folder plans and runs are saved in (default: aitd)`;

const HELP = { run: RUN, plan: PLAN, replay: REPLAY, mcp: MCP, models: MODELS, login: LOGIN, doctor: DOCTOR, history: HISTORY };

/** Help text for a command, or the top-level help when the command is unknown or missing. */
export function helpText(command) {
  // The main help ends with which AI a run would use, so a mix of exported keys is never a surprise.
  return HELP[command] ?? `${MAIN}\n${aiStatus()}`;
}
