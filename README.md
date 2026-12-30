English | [Türkçe](README.tr.md)

<h1><picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/analitikisler/ai-tag-debugger/main/cini/logos/lockups/ai-tag-debugger-dark.svg"><img src="https://raw.githubusercontent.com/analitikisler/ai-tag-debugger/main/cini/logos/lockups/ai-tag-debugger-light.svg" alt="ai tag debugger" height="40"></picture></h1>

**An open-source AI agent that QA-tests your website's analytics and ad tracking.**

An AI model drives a real browser through your key journeys (product → cart → checkout, lead forms) like a real visitor. While it browses, `ai-tag-debugger` records every tracking hit (GA4, Google Ads, Meta Pixel, TikTok and about a dozen more platforms) and every dataLayer push. It then checks them against your measurement plan and Consent Mode setup and writes a plain-language report of what broke and how to fix it, in English or Turkish.

Use it in two ways:

- **From your terminal or CI**, with your own API key for Anthropic (Claude), OpenAI, Google Gemini, or any OpenAI-compatible API (Kimi, GLM, DeepSeek, OpenRouter, a local Ollama and more).
- **From your AI chat app** (Claude, ChatGPT, Gemini and other apps that support MCP). The app's own model drives the audit, so you don't need a separate API key.

Built by [Analitik İşler](https://analitikisler.com). MIT licensed.

```
▶ checkout (mobile)
  Accept cookies
  Open the first product
  Add to cart
  Open the cart
  Go to checkout
  …
  Place the order
  ✓ All scripted steps completed. · 20 tracking hits captured

2 broken · 1 risk · 1 warning · 0 info · 4 ok
Report: reports/demo/localhost/runs/2026-10-16_0800/report.html
```

## Why

Tracking breaks silently. A redesign renames a button, a new template forgets a field, a consent banner update lets pixels fire too early. Nobody gets an alert. You find out weeks later, after ad platforms have optimized on bad conversions.

Manual tag QA catches this, but it's tedious, so it rarely happens after every release. `ai-tag-debugger` makes it a command you can run in CI.

## What it checks

| Check | Example finding |
|---|---|
| Missing events | `purchase` never fired on the checkout journey |
| Missing parameters | `purchase` sent without `value` and `currency` on mobile |
| Invalid purchase value | `purchase` sent with `value` `0`, a negative number or text such as `"free"` |
| Invalid purchase currency | `purchase` sent with currency `usd` or `TL` instead of a 3-letter ISO code such as `USD` or `TRY` |
| Empty purchase items | `purchase` sent with an empty `items` list |
| Missing purchase currency or order ID | `purchase` sent with `value` and no `currency`, or without `transaction_id`, even with no plan |
| Purchase total | `purchase` sent with `value` 120 when its items add up to 90 and shipping, tax or a discount doesn't explain it |
| Repeated purchase | The same order ID sent again when the thank-you page is reloaded |
| GA4 rules and limits | An event name with a space or over 40 characters, or a parameter value over 100, which GA4 cuts without an error. The parameter limit is a standard property's; a 360 property keeps more |
| Blocked by the site's security policy | The site's Content-Security-Policy doesn't allow `connect.facebook.net`, so the Meta pixel never loads for anyone |
| Data lost before GA4 | The dataLayer push had `value` and 3 items, and the GA4 hit has no `value` or only 1 item. A different value is info, since a tag can change it on purpose |
| Route changes in a single-page app | A page opened without a full load sent no GA4 `page_view`, or one with the previous page's address or title. Chrome extension only: the CLI does not record routes |
| Purchase mismatch | GA4 sends `value` 120 and Meta sends 115 for the same order ID |
| Duplicates | `add_to_cart` sent twice by one click |
| Consent | Meta `PageView` fired before the visitor accepted cookies, Consent Mode default missing or set too late, Consent Mode v2 signals (`ad_user_data`, `ad_personalization`) missing, tracking cookies set before consent, tags or cookies still active after the `decline_cookies` journey rejects the banner, a reject button that does nothing, a Consent Mode default the page pushed that the Google tag never applied (for example pushed as a plain array instead of through `gtag()`). Defaults and updates a consent platform sets inside GTM, which never show in the dataLayer, are read from the Google tag's own state. On a banner with IAB TCF: Google hits that say ad storage was granted while the visitor refused it (`tcf_mismatch`), and Google Ads, Criteo, Taboola, Outbrain or Amazon Ads hits sent although the visitor refused that vendor (`tcf_vendor_refused`) |
| Personal data | An email address sent to an ad platform in plain text |
| Empty customer data | Meta or Google Ads user data that is the word `undefined`, or the hash of it or of an empty field, so the conversion matches no one |
| Unplanned events | Events firing that aren't in your measurement plan. GA4's automatic events (`first_visit`, `session_start`, `user_engagement`) and enhanced measurement events (`page_view`, `scroll`, `click`, `view_search_results`, `video_*`, `file_download`, `form_start`, `form_submit`) never count, since no tag sends them. When one of them is planned and missing, the finding names the enhanced measurement setting that sends it; `first_visit` and `session_start` are read from the flags GA4 puts on its other hits. |
| Plan coverage | Each planned event sorted into implemented, missing, missing parameters, wrong values or not checked (see [Plan vs. site](#plan-vs-site)) |
| Campaign parameters | `utm_campaign` or `gclid` on the landing address dropped by a redirect, or missing from the page address the hits report. The visit would be credited to direct traffic |
| Click id and client id cookies | A Google Ads tag ran with ad storage granted, but `_gcl_aw` never held the landing page's `gclid`, so conversions can't be tied to the click; or the GA4 client id in `_ga` changed mid-visit, which splits one visitor into two users |
| Pages that aren't the site | A bot challenge (Cloudflare, DataDome, HUMAN, Akamai) shown instead of the page, or a page that crashed in the browser, such as a Next.js "Application error" after its own scripts came back as HTML. Events not seen on such a run are unverified rather than missing |
| Server-side tracking | One event ID used for two different events, or a Meta event ID that doesn't match the `event_id` on the GA4 hit a server container turns into a Conversions API event |
| Logged-in tracking | After logging in with the test account, GA4 hits went out without the site's user ID (`uid`), so GA4 can't tie the visit to the account |

Platforms: GA4 (including server-side GTM endpoints and Google tag gateway paths on the site's own domain; hits to a server container are marked server-side, and Stape and Elevar requests are recognised), Google Ads conversions, Meta Pixel, TikTok Pixel, basic X Pixel events, LinkedIn Insight Tag, Microsoft Advertising UET, Criteo OneTag, and Pinterest, Snapchat, Reddit, Taboola, Outbrain, Amazon Ads and Klaviyo events. Adobe Analytics, Matomo, Piwik PRO, Yandex Metrica, Segment, Amplitude and Mixpanel events are read too (page views, links, goals, site search and ecommerce orders), and Microsoft Clarity and Hotjar tag loads name the project or site id.

When GA4 hits go to a server container on another host, or its loader is served from one, the report adds an info finding: the events it forwards to ad platforms never pass through the browser, so they can't be seen here.

With a `gtm_container` export, each broken event also names the GTM tag that sends it and the trigger it fires on, or says that no tag sends it. Each tag then says whether its trigger fired in that journey and, when it did not, why: the tag is paused, no dataLayer push carried the trigger's event, a trigger condition failed (with the value the push had, read from the cumulative dataLayer the way GTM's Data Layer Variables read it), an exception trigger blocked it, or the consent it needs was denied when the event fired. When everything fired and the hit is still wrong, it says so, pointing at the tag's own setup. Click, form, visibility and timer triggers are evaluated by GTM in the page, so they are reported as not evaluable unless their `gtm.click`-style event reached the dataLayer. All of this is evaluated from the captured dataLayer, with no AI model.

### Choose the platforms to check

By default an audit checks GA4, Google Ads, Meta and TikTok, and also any other platform the site turns out to use. That platform is checked from its first request, with no setting needed. Choosing platforms turns this detection off. Pick a fixed list with `--platforms ga4,meta,x`, `"providers"` in the config, or `providers` on the MCP `start_audit` and `run_audit` tools. You can choose from `ga4`, `google_ads`, `meta`, `tiktok`, `x`, `linkedin`, `microsoft_ads`, `pinterest`, `snapchat`, `criteo`, `reddit`, `taboola`, `outbrain`, `amazon_ads`, `klaviyo`, `adobe`, `matomo`, `piwik_pro`, `yandex_metrica`, `segment`, `amplitude`, `mixpanel`, `clarity`, `hotjar`, `insider`, `doubleclick` and `adsense`. Events are parsed for GA4, Google Ads, Meta, TikTok, X, LinkedIn, Microsoft Ads, Pinterest, Snapchat, Criteo, Reddit, Taboola, Outbrain, Amazon Ads, Klaviyo, Adobe Analytics, Matomo, Piwik PRO, Yandex Metrica, Segment, Amplitude and Mixpanel. Clarity and Hotjar show their tag loads, and the others show their network requests. `--providers` still works as the old name of `--platforms` and prints a note.

Requests to platforms you didn't choose are still answered locally, so they never reach those accounts either. They are left out of the timeline, the CSV and the checks, and only counted: the report lists them with their request counts (for example "61 out-of-scope requests were skipped: Microsoft Clarity, DoubleClick"), and each step says how many it skipped. Without `--platforms`, any platform your measurement plan names or the site sends to is added to the default list. Planned events for platforms you did leave out are listed in one info finding instead of being reported as missing. Tag manager and consent platform requests are always shown.

### Consent scenarios

Each audit also opens the start page once per consent choice, each time in a fresh browser and like an ad click (with the same test campaign parameters as the journeys, unless `campaign_checks` is `false`): no choice and on to the next page, accept all, reject all and analytics only. The choice goes through the consent platform's own API (OneTrust, Cookiebot, Usercentrics, Didomi or Efilli) or, for CookieYes, its named buttons and switches, or else by clicking the banner's buttons. The report then shows how many hits each tag sent after each choice. Analytics only works with OneTrust (it turns on the group OneTrust's Consent Mode setting gives `analytics_storage`), Cookiebot and CookieYes, and with Efilli when its own Consent Mode integration is on (it turns on the category Efilli maps `analytics_storage` to); with other platforms that column says "Not supported here". A tag that sends after reject all, or on the next page when the visitor made no choice (browsing on is no consent under the GDPR or KVKK), is flagged, except cookieless Consent Mode pings. An advertising tag that sends after analytics only is flagged unless it was sent with ad storage denied. The table is at the top of the **Journeys** tab and above the findings in `report.md`. It is skipped when the page shows no banner the tool can answer, and when a saved site is replayed.

Under it, the **Consent matrix** puts the choices side by side, from the page each one leads to: the first Google hit and the consent it carries, whether the campaign parameters reached it, whether the GA4 client id the visitor had before choosing was kept, whether `_gcl_aw` holds the landing `gclid`, the cookies set, how long after the page started each tag was called, and the Google tag's own consent. What should not happen with a choice is marked: tracking cookies before a choice, without one or after reject all, a client id that changes on accept, and a UTM parameter lost from the first hit. The same matrix is in `report.md`, and the `consent_matrix` MCP tool runs it on its own.

The **Consent** section also names the consent platform the site runs. For Efilli it says when the site's bundle was compiled, which language's setup is in force, its categories, whether Efilli's own Consent Mode integration is on and the category each signal maps to (and, when it is off, that the signals come from somewhere else, such as a GTM template), and whether auto-blocking and IAB TCF are on. For CookieYes it gives the law its banner follows, its categories, how it maps them to Consent Mode (the same on every site: advertisement to `ad_storage`, `ad_user_data` and `ad_personalization`, analytics to `analytics_storage`, functional to `functionality_storage` and `personalization_storage`, necessary to `security_storage`), how many providers it holds back, and when its site script last changed. For OneTrust: its version, the consent model and region it applied to the visit, its groups, whether its Consent Mode setting is on and which group grants each signal, ads data redaction, IAB TCF, and when the site last published its setup. For Cookiebot: its version, consent model and region, its fixed mapping (marketing to the three ad signals, statistics to `analytics_storage`, preferences to `functionality_storage` and `personalization_storage`), whether its Consent Mode integration is on, ads data redaction, auto-blocking, IAB TCF, and when its setup was last published. When a platform counted the visit as consent given without a choice (an opt-out region), the card says so, since tags then run before any choice. Other platforms are named, with the date their script last changed. A reject button inside a banner drawn in a shadow root, as Efilli's is, is checked like any other. No AI model is called, but the start page is opened again for each choice, up to four more times. Set `"consent_scenarios": false` in the config to turn it off.

## How it works

1. **Browse:** the AI model gets a goal in plain language ("add any product to the cart and complete checkout with the test payment") and a text view of the page. It acts through two tools, `browser_action` (goto, click, fill, select, scroll, wait) and `finish`, one step at a time with Playwright.
2. **Capture:** every request to a tracking endpoint is parsed into normalized hits and tagged with the step that caused it. Every dataLayer push is recorded through an init script, including `gtag('consent', ...)` commands. By default, the collection requests of every platform the tool can parse (GA4, Google Ads, Meta, TikTok, X, LinkedIn, Microsoft Ads, Pinterest, Snapchat, Criteo, Reddit, Taboola, Outbrain, Amazon Ads, Klaviyo, Adobe Analytics, Matomo, Piwik PRO, Yandex Metrica, Segment, Amplitude and Mixpanel), plus Google's conversion, remarketing and consent pings, are answered locally, so **test traffic doesn't reach those real accounts**. Tag scripts (Clarity's and Hotjar's among them) and requests to vendors the tool only recognises by host still go out; the network part of the timeline shows each call and whether it was answered locally.
3. **Check:** deterministic rules compare the hits with your measurement plan. This part needs no API calls, so results are reproducible.
4. **Explain:** the model reads the findings, the hits per step and (optionally) your GTM container export. It writes the likely cause and fix for each problem, naming the tags and triggers involved.

## AI providers

Bring your own API key. `ai-tag-debugger` uses the official SDK of each provider:

| Provider | API key variable | Default model |
|---|---|---|
| Anthropic (Claude) | `ANTHROPIC_API_KEY` | `claude-opus-5-5` |
| OpenAI | `OPENAI_API_KEY` | `gpt-5.5` |
| Google Gemini | `GEMINI_API_KEY` | `gemini-pro-latest` |
| Cloudflare Workers AI | `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` | `@cf/meta/llama-3.3-70b-instruct-fp8-fast` |

Without `--provider`, the first setting found decides, in this order: `OPENAI_COMPATIBLE_BASE_URL`, Vercel AI Gateway (`AI_GATEWAY_API_KEY`), Cloudflare Workers AI, Anthropic, OpenAI, Gemini. Choose explicitly with `--provider anthropic|openai|gemini|vercel|cloudflare` or `"provider"` in the config, and pick another model with `--model`. `--model cheap` picks each provider's small, inexpensive model for routine runs in CI: `claude-haiku-5-5`, `gpt-5.5-mini`, `gemini-flash-latest`, or `anthropic/claude-haiku-5.5` on Vercel. `aitd models` lists the models your key can use right now, newest first, straight from the provider, so new releases are in it without an update (not on Cloudflare). Cloudflare has one model in its list here, so `cheap` and the default are the same there. Navigation asks for low reasoning effort to keep runs cheap; explanations ask for high effort and structured JSON output.

### Any OpenAI-compatible API: Kimi, GLM, DeepSeek, OpenRouter, Ollama and more

Many providers offer an API that works like OpenAI's. Point `ai-tag-debugger` at it with its address and a model id:

```bash
export OPENAI_COMPATIBLE_API_KEY=...        # leave unset for a local Ollama
ai-tag-debugger run --site https://yourshop.com --journey add_to_cart \
  --provider openai-compatible --base-url <API address> --model <model id>
```

| Provider | `--base-url` |
|---|---|
| Moonshot (Kimi) | `https://api.moonshot.ai/v1` |
| Z.ai (GLM) | `https://api.z.ai/api/paas/v4` |
| DeepSeek | `https://api.deepseek.com` |
| Mistral | `https://api.mistral.ai/v1` |
| Groq | `https://api.groq.com/openai/v1` |
| OpenRouter (hundreds of models) | `https://openrouter.ai/api/v1` |
| Ollama on your computer | `http://localhost:11434/v1` |

Use the model id from your provider's documentation. You can also set `OPENAI_COMPATIBLE_BASE_URL` and `OPENAI_COMPATIBLE_MODEL` instead of the flags, or `"provider"`, `"base_url"` and `"model"` in the config. When the API can't return strict JSON schemas, the explanations fall back to plain JSON mode.

### Vercel AI Gateway

One key for many models. Set `AI_GATEWAY_API_KEY` from your Vercel dashboard and pick a model as `<provider>/<model>`:

```bash
export AI_GATEWAY_API_KEY=...
aitd run --site https://yourshop.com --journey purchase --model google/gemini-3.6-flash
```

Without `--model` it uses `anthropic/claude-opus-5.5`. Usage and costs show in Vercel's AI Gateway dashboard and are billed by Vercel. To see which AI a run will use, run `aitd`: the last line says, for example, `AI: vercel (anthropic/claude-opus-5.5) · also set: anthropic (pick with --provider)`.

### Cloudflare AI Gateway

To see logs, costs and rate limits for every AI call, send them through [Cloudflare AI Gateway](https://developers.cloudflare.com/ai-gateway/). Your provider key stays the same:

```bash
export AI_GATEWAY_URL=https://gateway.ai.cloudflare.com/v1/<account id>/default
export AI_GATEWAY_TOKEN=...   # only if the gateway has authentication on
```

This works with `anthropic`, `openai` and `gemini`. Leave caching off in the gateway so each run sees your live site. To run models on Cloudflare itself, see [Cloudflare Workers AI](#cloudflare-workers-ai).

**A word on model choice.** The AI browses by calling tools, one step at a time, for 5 to 30 steps. Models differ a lot in how reliably they do that: smaller and local models may click the wrong thing, loop, or stop early. The checks stay correct whatever the model does, because they come from the captured hits, but a journey that doesn't finish can't show its later events. If a model struggles, try a larger one, a ready-made journey with a short goal, or `--max-steps`. The Anthropic, OpenAI and Gemini defaults are the tested ones.

### Cloudflare Workers AI

Open models on Cloudflare's network, billed per use by Cloudflare. Create an API token with Workers AI permission, and find your account ID in the Cloudflare dashboard:

```bash
export CLOUDFLARE_API_TOKEN=...
export CLOUDFLARE_ACCOUNT_ID=...
aitd run --site https://yourshop.com --journey purchase
```

Without `--model` it uses `@cf/meta/llama-3.3-70b-instruct-fp8-fast`. When both variables are set, Cloudflare is picked before Anthropic, OpenAI and Gemini, so pass `--provider` to use one of those instead.

Adding a native provider means implementing two functions in [`src/providers.js`](src/providers.js): a tool-calling conversation and a structured JSON call.

## Quick start

Requires Node 22+.

```bash
npm install -g @analitikisler/ai-tag-debugger
npx -y playwright@1.65.1 install chromium   # the browser version this release uses
export ANTHROPIC_API_KEY=...                # or OPENAI_API_KEY, or GEMINI_API_KEY

ai-tag-debugger run --site https://staging.yourshop.com --journey add_to_cart --headed
```

The global install also adds `aitd`, a short alias: `aitd run --site … --journey add_to_cart` does the same.

Or run it without installing: `npx -y @analitikisler/ai-tag-debugger run --site … --journey add_to_cart`.

Run `aitd --help` to see the commands, and `aitd run --help` (or `plan`, `replay`, `mcp`, `models`, `login`, `doctor`, `history`) for each command's options. If something does not work, `aitd doctor` checks Node, Chromium, your AI key and the data folder, and says what to fix.

### Try the demo shop (from source)

The repository includes a demo shop with three deliberate tracking bugs:

```bash
git clone https://github.com/analitikisler/ai-tag-debugger.git
cd ai-tag-debugger
npm install
npx playwright install chromium   # run again after upgrading, so the browser matches Playwright
npm run demo:serve                # in one terminal: http://localhost:4321
node src/cli.js run --config examples/demo.config.json --data-dir reports/demo
open reports/demo/localhost/runs/*/report.html
```

No API key yet? Replay the fixed steps without any AI model:

```bash
node src/cli.js run --config examples/demo.config.json --scripted --no-ai --data-dir reports/demo
```

## Just ask

You don't have to learn the options first. Put a plain sentence in quotes and aitd turns it into the matching command, prints that command and asks `Run this? (Y/n)` before it runs anything:

```bash
aitd "check my google analytics tags"
# aitd run --platforms ga4
# Run this? (Y/n)
```

| You type | aitd runs |
|---|---|
| `"Check my google analytics tags"` | `aitd run --platforms ga4` |
| `"What changed on my site since the last run"` | `aitd run` (every run already reports what changed) |
| `"Compare my site against the plan"` | `aitd run --against latest` |
| `"What custom events does my site need"` | `aitd plan --topic custom-events` |
| `"Is my Meta pixel firing on checkout?"` | `aitd run --platforms meta --goal "reach checkout"` |
| `"Test signing up for the newsletter"` | `aitd run --goal "sign up for the newsletter"` |
| `"Does my purchase event send the right revenue?"` | `aitd run --journey purchase` |
| `"Make a tracking plan for example.com"` | `aitd plan --site https://example.com` |
| `"What ecommerce events should an online shop track?"` | `aitd plan --topic ecommerce` |
| `"Check TikTok and Google Ads on the contact form"` | `aitd run --platforms google_ads,tiktok --goal "submit the contact form"` |

Add `-y` to skip the question: `aitd -y "check my google analytics tags"`.

If a sentence leaves something out, aitd asks one short question instead of guessing: plan or run, which site, or what to test. Reports can't be filtered from a sentence yet (`"Show me only the errors from the last report"` says so). Without an AI key, a small keyword matcher handles the common phrases. With one, the AI reads any wording, but it can only pick options that exist, so it never invents a flag.

## Plan, then audit

A run checks what a site sends against a **plan**: the events, parameters and user properties you expect. Three steps:

```bash
# 1. Draft a plan. The AI explores the site and proposes what should be tracked.
aitd plan --site https://yoursite.com

# 2. Optional: edit it in a spreadsheet, then save the edited copy as a new plan.
aitd plan export latest --site https://yoursite.com     # writes plan.xlsx next to the plan
aitd plan import plan.xlsx --site https://yoursite.com  # saves a new plan; the old one is untouched

# 3. Audit the site against the plan.
aitd run --site https://yoursite.com --against latest
```

**Drafting a plan** needs no tracking code. The AI explores one page of each type: the home page, a category, a product, the cart, the first checkout step, search, and any sign-up or contact forms. It never pays, and it never submits a form with personal details. `--provider`, `--model` and `--max-steps` (default 25, the most AI steps) work as they do for `run`. The output prints "Page types found" and "Not present on this site", so you can see which page types the AI reached. A small site, with only 2 pages, is fine.

To draft a plan for one kind of event only, add `--topic`: `custom-events`, `ecommerce`, `forms` or `consent`. The plan then covers just those events, and the rest of the plan format is unchanged:

```bash
aitd plan --site https://yoursite.com --topic ecommerce
```

The plan is saved in a new folder, `aitd/<domain>/plans/<id>/`, as `measurement-plan.json` and a readable `plan.html`. For each event it lists:

- `name` and `platform`. Events specific to your site, such as a size guide or a store locator, are marked `custom: true`.
- `description` and `trigger`: the page type and the visible label of the element that fires the event.
- `parameters`: each with a description and an example value. Custom parameters are marked. `required_params` lists the ones that must be present.
- `user_properties`: suggested ones such as `customer_type`, each with a description and an example.

Events your site already sends are marked `"seen": true`.

Review the plan before you use it. The examples and suggestions come from the pages the AI saw, so check that each event fits your business. The extra fields are ignored by the checks.

**Spreadsheet import and export.** `aitd plan export <plan> --site <url>` writes `plan.xlsx` next to the plan, with one row per event parameter on an `events` tab (`event, platform, parameter, required, example, trigger, description`) and one row per user property on a `user_properties` tab. Add `--format csv` to get `events.csv` and `user_properties.csv` instead; CSV needs no extra package. `.xlsx` uses one small library, `fflate`, which is installed with the tool as an optional dependency. `aitd plan import <file> --site <url>` reads the spreadsheet back (from Google Sheets, use File > Download > Microsoft Excel (.xlsx), or download each tab as CSV: `Shop plan - events.csv` is imported together with `Shop plan - user_properties.csv` beside it, and checkbox cells work as yes/no) and saves it as a new plan folder. Import never edits an existing plan. Unknown columns are ignored with a warning, and an error names the tab, row and fix, for example `events, row 7: "required" must be yes or no (found "maybe").`

`measurement-plan.json` looks like this:

```json
{
  "consent_mode": true,
  "events": [
    { "platform": "ga4", "name": "add_to_cart", "required_params": ["currency", "value", "items"] },
    { "platform": "ga4", "name": "purchase", "journeys": ["checkout"], "required_params": ["transaction_id", "currency", "value", "items"] },
    { "platform": "meta", "name": "Purchase", "journeys": ["checkout"], "required_params": ["value", "currency"] }
  ]
}
```

`platform` is a platform key such as `ga4`, `google_ads`, `meta` or `tiktok`; every key `--platforms` takes is allowed. `journeys` limits where an event is expected (default: every journey). Set `allow_multiple: true` for events that may legitimately fire more than once per action.

Event names are matched loosely, so `dl_add_to_cart` (Elevar), `addToCart` and `Add To Cart` count as `add_to_cart`, and `transaction` or `order_completed` as `purchase`. Add your own with `"aliases": ["my_event"]` on a planned event. Required parameters are also found under their usual other names: `products` for `items`, `revenue` for `value`, `order_id` for `transaction_id`.

**Auditing against a plan.** `run --against <plan>` takes `latest` (or `last`), `first`, a plan ID, or a path to a plan file or its folder. When `--site` is not given, the site comes from the plan. Give the run a journey as well and it walks only that flow, checking only the plan events expected there; the rest of the plan is reported as not checked, never as missing. Used alone, `--against` derives up to six journeys from the plan: it groups the planned events by the page they are triggered on and makes one journey per page, at most six (the smallest groups share the last journey), with no extra AI call. The chosen journeys are printed before the browser starts. Every report header then says `Checked against plan <id>`.

`run` needs something to test: `--against`, `--journey`, `--goal`, or journeys in your config file. Without one, it stops before opening the browser with `Nothing to test. Add --against latest, --journey <id> or --goal "<text>".`, so it can't wander and spend API usage. If a site has no plan yet, `run --against` says `No plan yet for example.com. Draft one with: aitd plan --site https://example.com`.

`aitd plan list --site <url>` lists the site's plan IDs, oldest first.

**Learn the plan from the first run.** When a site has no saved plan, a run without `--against` or `--out` lists the events the site already sends and asks whether to save them as its plan:

```
No plan yet for this site. It already sends 3 events: ga4:page_view, ga4:purchase, meta:PageView
Save them as the site's plan? (Y/n)
```

Say yes, and the next runs can check against it with `--against latest`. A parameter that every hit of an event carries becomes one of its required parameters. No values are copied, so nothing a visitor typed ends up in the plan. In a script or CI job nothing is saved unless you add `--yes`; the run then prints the `aitd plan --site` command for drafting a fuller plan.

### Plan vs. site

When a run uses `--against`, the report has a **Plan vs. site** section: at the top of `report.md`, and in the Coverage section of `report.html`. Each planned event lands in one bucket:

| Bucket | Meaning |
|---|---|
| Implemented | Planned, fired, all required parameters present, no value problems |
| Missing | Planned for a journey the run walked, but never fired |
| Missing params | Fired, but a required parameter is absent |
| Wrong values | Fired with a value problem, from the same checks as purchase value, currency, order ID and items |
| Unplanned | Fired, but isn't in the plan (GA4's automatic and enhanced measurement events never are) |
| Not checked | Planned, but its journey or platform wasn't part of this run |

The coverage score is implemented divided by the planned events that were checkable (all except not checked), shown overall and per platform, for example `Coverage 7 of 11 (64%), 2 events not checked`. The same entries are in `plan-check.json`, one per planned event with its bucket. Exit codes don't change: `--fail-on` still looks at finding severity. Without `--against`, the report is exactly as before.

When the plan is not the site's first, the header compares it with the version saved before it: `Plan changed since 2026-10-01_0900: 1 added, 0 removed, 2 changed`, or `Plan unchanged since 2026-10-01_0900`. The header in `report.html` and `report.md` then lists each change: `+` for an added event, `−` for a removed one and `~` for a changed one, followed by what changed (required parameters, parameters or journeys). The first version has nothing to compare with, and `capture.json` keeps the same comparison under `planChanges`.

### Tag inventory

Every report also has a **tag inventory**: each vendor the site sent requests to, marked first party when its requests went to the site's own domain, third party when they went to the vendor, or both. It shows how many pages the vendor was seen on and the cookies tied to it. Cookies that no vendor owns are listed apart, as first or third party. Only cookie names are recorded, never their values, with two exceptions that are derived rather than copied: the GA4 client id that `_ga` holds (GA4 hits carry it anyway), and whether `_gcl_aw` and `_fbc` hold the click ids the landing page was opened with. Each step also notes which cookies it added, changed or removed, by name, in its **Cookies** tab under **Journeys**. It is the **Inventory** section of `report.html` and a table in `report.md`.

### Google containers

Under the inventory, **Google containers** lists every GTM container (`gtm.js`) and Google tag (`gtag/js`) the pages loaded, and how each one got there. The browser notes every container script as it is added and, when a script added it, which scripts were running at that moment, so the source is read from the page itself rather than guessed from network requests:

| Source | Meaning |
|---|---|
| A script tag in the page's HTML | The `gtag.js` snippet, or `gtm.js` referenced directly |
| Inline code in the page | The GTM snippet, or a hand-written loader |
| Another script on the page | A consent platform, the site's bundle or another tag manager; its address is given |
| A Custom HTML tag in GTM-… | A Custom HTML tag in that container inserted it |
| A Google tag in GTM-… | A Google tag or template in that container, through GTM's `load_google_tags` |
| GTM-… itself | One GTM container loaded another: a Zone or a tag template |
| A `gtag('config')` command | The Google tag loaded the destination because the page configured it |
| An event's `send_to` with no config | The Google tag loaded the destination only because an event was sent to it |
| A destination of the Google tag | The Google tag loaded it with no command in the page, such as a linked destination |

Each row also gives the container's published version (the number its `gtm.js` or `gtag/js` data opens with, as in GTM's Versions tab), the script's size and how long it took to load, the dataLayer the container reads (`l=`), whether it came from Google or from the site's own domain (the Google tag gateway or a server container), the GTM environment when the snippet names one, and the pages it loaded on. A container reading a dataLayer of another name has its pushes recorded too, marked with that name. `report.md` has the same table. Over MCP, step results and `get_step` list the containers each step loaded, `get_containers` lists them all while the audit is open, `finish_audit` and `run_audit` end with them, `get_report` returns them with `part: "containers"` and the JSON timeline carries them per step. `capture.json` keeps the loads under `containerLoads`. The environment token (`gtm_auth`) and the page's query string are never kept.

[The guide](docs/guides/containers-and-widgets.md) explains each finding below with what to do. After every step the tool also reads Google's own registry of the containers that ran (`google_tag_manager`), so a container that downloaded but never ran is reported, and a container the page only preloaded (`<link rel="preload">`), or that ran without the tool seeing it added, still gets a row. Seven checks read it: `container_not_run` (warning) for a GTM container that was downloaded or asked for but never ran, so none of its tags fired, or `container_held` (info) instead when a consent platform held it back and the run never consented; `container_failed` (warning) for a container script that failed to load or was answered with an error, so none of its tags ran, `container_duplicate` (warning) for a container loaded more than once into one page, `container_environment` (warning) for a GTM environment (`gtm_preview`, `gtm_auth`) loaded instead of Live, `datalayer_split` (info) for containers on one page reading different dataLayers, and `container_send_to_only` (info) for a destination that only an event's `send_to` loaded, with no `gtag('config')` for it.

### Embedded widgets and iframes

Hits, dataLayer pushes, vendor calls and container loads sent from inside an iframe record which iframe: its origin, the page it is embedded in, and whether it is on the site's own site (a checkout or form on a subdomain) or someone else's (a booking or chat widget, a payment form, a video). A hit from a third-party iframe still counts as the site's when it goes to an account the site's own tags use: a GA4 ID, Ads conversion ID, pixel or container the page or a same-site iframe uses or configures, as when a booking engine is set up with the site's GA4 ID. Otherwise it is the widget's own tracking.

A widget's own hits are left out of everything that judges the site's tracking: plan matching, coverage, duplicates, unplanned events and the scores. A widget's `purchase` to its vendor's property can't pass for the site's, and its events aren't listed as the site's. They still count for consent and personal data, since the site answers for what the widgets it embeds collect; those findings begin with "In an embedded widget from …". Each widget that tracked is named once in a `widget_tracking` (info) finding with its accounts and events, and a container running in a same-site iframe beside one in the page is noted as `iframe_container` (info): the page's dataLayer pushes and consent never reach it. A widget's dataLayer pushes are kept apart too, so its consent commands don't stand in for the site's.

Each widget also gets a line in the **Embedded widgets** card under the inventory and a table in `report.md`: the pages it was embedded in, the containers it loaded itself, the tracking it sent to its own accounts and to the site's, and the events and consent commands in its own dataLayer. The page's tags can't read a widget's dataLayer, so an event the widget pushed there (a `booking_complete`, say) reaches the site's accounts only if the widget sends it to them. The events no hit to the site's accounts carried are listed as not sent, and reported as `widget_events_unshared` (info): a booking or payment completed in the widget can be missing from the site's analytics and ad accounts.

When an iframe posts an event to the page with `postMessage` (a form or checkout saying it is done), the **Messages from iframes** card lists it with what the page did next: pushed or sent the same event, did something else within 3 seconds (perhaps the same event under another name), or nothing, which is reported as `iframe_message_unhandled` (info). Only the message's name and field names are recorded, never values; housekeeping messages (resizing, ready and heartbeat pings) are left out. `capture.json` keeps them under `frameMessages`. The guide [Google containers, embedded widgets and iframes](docs/guides/containers-and-widgets.md) explains every finding here with what to do, including a page listener that relays an iframe's event to the dataLayer.

`capture.json` keeps the widget's hits under `widgetHits` and its pushes under `widgetDataLayerLog`, and every iframe entry has a `frame`. The Google containers card says which ran in an iframe. Over MCP, step results mark each hit from an iframe and whether the plan checks will count it, pushes from an iframe are prefixed with it, and the JSON timeline lists a widget's hits per step under `widget_hits`. Captures from older versions have no frames, so all of their hits stay the site's.

### Folder layout and plan IDs

Plans and runs are kept in `aitd/` in the folder you run the tool from:

```
aitd/
  example.com/                      the site's host, without www.
    plans/2026-10-16_0900/          measurement-plan.json, plan.html, plan.xlsx (after an export)
    runs/2026-10-16_0912/           report.html, report.md, timeline.csv, capture.json, steps.json,
                                    junit.xml, summary.json and plan-check.json (with --against)
    history.json                    a small summary of every saved run, for the trend (see below)
```

An ID is the local time, `YYYY-MM-DD_HHMM`. When that minute is already taken, seconds are added (`_HHMMSS`). Nothing is ever replaced: each draft, import and run gets a new folder. Use `--data-dir <dir>` to keep the `aitd/` folder somewhere else. `replay` and `--save-site` folders are not affected.

Each report has a "Changed since last run" section that compares the run with the site's previous one in `runs/`, for example `2 events fixed, 1 new problem`, and lists each one: what was fixed (with what it was), what is new, and what is still open. When both runs used `--against`, it compares plan coverage (an event that went from Missing to Implemented is fixed); otherwise it compares the health findings. The first run for a site says there is nothing to compare yet. There is no flag to set. The comparison is also saved under `changes` in `capture.json`.

### Trend over runs

From the second saved run on, the tool also looks at the site's last 30 runs together. After the counts, the CLI prints the verdict line and up to three trend lines:

```
2 broken · 1 risk · 1 warning · 0 info · 4 ok
Verdict: Fail · purchase tracking is broken on mobile · score 25/100
Trend over 5 runs (2026-10-01 → 2026-10-07): improving. Now 0 broken · 1 risk · 2 warning; 3 runs ago 2 broken · 1 risk · 0 warning.
Open longest: Meta PageView before_consent in 4 places since 2026-10-01 (5 runs); GA4 add_to_cart duplicate in 4 places since 2026-10-03 (3 runs).
Journeys that do not finish every time: checkout (mobile) 80%.
```

The same lines, with a text sparkline of the runs (one character per run, `·` for a run whose journeys did not all finish), make the **Trend** section of `report.md` and `report.html`. A problem counts as *open* while the last run that completed its journey still showed it; a run whose journey stopped early proves nothing, so it neither fixes nor reintroduces anything. *Flapping* problems (seen, gone, back again) are named, because they usually depend on timing or on the product the AI picked rather than on a fix. The direction compares the last few complete runs with the ones before them.

`aitd history --site <url>` prints the trend on its own: one row per run with its counts and score (`3·broken + 2·risk + warning`, lower is better), the sparkline and the lines above. `--limit <n>` reads only the newest `n` runs (default 30), `--lang tr` switches the lines to Turkish, and `--json` prints the trend series, the per-finding timeline (first seen, last seen, open since, fixed in, flapping) and the journey completion rates for scripts.

The summaries live in `aitd/<domain>/history.json`, about 2 KB per run, which every saved run updates after writing its `capture.json`. The file is a cache: a run folder that is not in it is read from its `capture.json`, a folder that was deleted drops out on the next update, and deleting the file is always safe. Runs sent to `--out` and replays are not part of the history.

## Choose what to test

You don't need a config file to start. Pick ready-made journeys, describe your own in plain language, check against a plan, and narrow the check to the events you care about:

```bash
# Check the site against its latest saved plan.
aitd run --site https://staging.yourshop.com --against latest

# Ready-made journeys come with a goal and the GA4 and Meta events to expect.
ai-tag-debugger run --site https://staging.yourshop.com --journey purchase --journey sign_up

# Describe a journey in your own words. The events you name are expected on it.
ai-tag-debugger run --site https://yoursite.com --goal "Subscribe to the newsletter in the footer" --events newsletter_signup

# Only check some events.
ai-tag-debugger run --config ai-tag-debugger.config.json --events purchase,add_to_cart
```

| Ready-made journey | What the AI does | Events it expects |
|---|---|---|
| `purchase` (or `checkout`) | Product → cart → checkout → order with the test payment option | GA4 `view_item`, `add_to_cart`, `begin_checkout`, `purchase`; Meta `AddToCart`, `InitiateCheckout`, `Purchase` |
| `add_to_cart` (or `cart`) | Opens a product and adds it to the cart | GA4 `view_item`, `add_to_cart`; Meta `AddToCart` |
| `sign_up` (or `signup`, `register`) | Creates an account with test data | GA4 `sign_up`; Meta `CompleteRegistration` |
| `lead` (or `contact`, `form`) | Fills in and sends a contact, quote or demo form | GA4 `generate_lead`; Meta `Lead` |
| `search` | Searches the site and opens a result | GA4 `search` with `search_term`; Meta `Search` |
| `login` (or `signin`) | Logs in with the [test account](#logging-in) | GA4 `login` |
| `decline_cookies` (or `decline`, `reject`, `reject_cookies`, `consent`) | Rejects all cookies on the banner, then browses a few pages like a visitor who said no | None of its own: the consent checks report what was still sent |

`--journey` also picks journeys from your config by id. With a config, ready-made journeys add their events to your plan.

### Logging in

Journeys that need an account can log in two ways.

**A test account.** Set its email (or `AITD_LOGIN_USERNAME` where the site asks for a username), its password and the site it belongs to on the computer running the tool:

```bash
export AITD_LOGIN_EMAIL=qa-test@yourshop.com
export AITD_LOGIN_PASSWORD='…'
export AITD_LOGIN_SITE=https://www.yourshop.com
```

`AITD_LOGIN_SITE` is required: without it the account is not used at all. An audit of any other site gets no account, so a page elsewhere can't ask for the password. For a login that passes through another host (a single sign-on page), list both, separated by a comma: `AITD_LOGIN_SITE=https://www.yourshop.com,login.yourshop-sso.com`.

The model never sees them. It fills login forms with the placeholders `{{login.email}}`, `{{login.username}}` and `{{login.password}}`, and the browser types the real values, only into pages on the sites `AITD_LOGIN_SITE` names and their subdomains, never into a frame or a page from another site, `allowed_hosts` included. An MCP server reached over HTTP offers no test account: the account lives on the server's computer, and its callers are elsewhere. Everything the tool keeps or shows has them turned back into their placeholders: the page views the model reads, the steps, hits, dataLayer pushes, network calls, saved steps and reports. The browser itself doesn't get them in its environment. The `login` journey uses the account, and any journey or MCP audit can. After a login, `user_id_missing` (info) reports GA4 hits that carry no user ID. Use an account made for testing, never a real customer's.

**A saved session**, for a login that needs a person: a CAPTCHA, a code sent to a phone, or single sign-on. `aitd login --site https://yourshop.com` opens the site in a browser window; log in by hand, press Enter in the terminal, and the session (cookies and storage) is saved to `aitd/<domain>/session.json`, readable only by you. `aitd run … --session saved`, the config's `session_file`, or `session: "saved"` on a local MCP server's `start_audit` start every journey logged in. The file holds a live login: keep it private, and save it again when the login expires.

### Using your own Chrome

Audits normally run in the tool's own Chromium. To watch them in your own Google Chrome instead, on your computer's own network, start Chrome with a debugging port and a profile folder for audits (Chrome refuses remote debugging on your everyday profile, and a folder of its own keeps audits away from it):

```bash
# macOS
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --remote-debugging-port=9222 --user-data-dir="$HOME/aitd-chrome"
# Windows
"C:\Program Files\Google\Chrome\Application\chrome.exe" --remote-debugging-port=9222 --user-data-dir="%USERPROFILE%\aitd-chrome"
# Linux
google-chrome --remote-debugging-port=9222 --user-data-dir="$HOME/aitd-chrome"
```

Then add `--connect http://127.0.0.1:9222` to `aitd run` or `aitd plan` (or `connect` in the config, or `connect` on a local MCP server's `start_audit`). Each journey opens a fresh private window in that Chrome, as clean as the tool's own browser, so every audit is a first visit with no cookies or consent choice left over; the window closes when the journey ends, and Chrome keeps running. Everything else works as usual: tracking requests are answered inside the browser, the site's host limits apply, and a [test account or saved session](#logging-in) logs in. Only a Chrome on the same computer (`127.0.0.1` or `localhost`) is accepted, and an HTTP MCP server never connects to one.

Not sure what to test? `aitd plan --site https://yoursite.com` drafts a measurement plan, and `--against latest` checks the site against it.

### Keeping API usage down

Each browsing step is one model call, so usage grows with **journeys × viewports × steps**, plus one call at the end to explain the findings. The checks themselves never call the model.

- **Run only the journeys you need.** This is the biggest saving: `--journey add_to_cart` instead of the full `purchase` journey takes a few steps instead of ten or more.
- **Run one viewport.** `--viewport mobile` halves the calls compared with desktop and mobile.
- **Cap the steps.** `--max-steps 15` stops a journey that wanders.
- **Expect bigger pages to cost more.** Each step sends the page view (up to 250 elements and 3,000 characters of text) to the model, so busy pages use more tokens per step than simple ones.
- **Repeat runs start from the last route.** Once a journey has completed on a site, the next run gives the AI the pages that run went through, in order, so it goes straight to the goal instead of exploring. The route is reused only for the same goal, from runs made with 0.14.0 or later, and only for AI runs. It isn't used with `--out` or `replay`. If the site changed and the route no longer fits, the AI takes another path.
- **Use `--events`** to keep the report focused. It doesn't shorten browsing, so it barely changes usage.
- **Replay without AI.** Every completed run saves the steps it took as `steps.json` in its run folder, and `--scripted --no-ai` repeats the last completed run's steps for a journey that has no fixed steps of its own. Run a journey once with the AI, then replay it on every deploy. See [Save the steps and replay them without AI](#save-the-steps-and-replay-them-without-ai).
- **Use a chat app.** Over MCP, the chat app's own model does the browsing, so no API key is used at all.
- **Transient failures don't cost a run.** A rate limit, an overloaded answer or a dropped connection from the model API (429, 529, 5xx and the like) is tried again up to 3 times with a growing wait, honoring `retry-after`, and a page load the network dropped or that timed out is tried once more after 2 seconds. Other errors, such as a bad key or a refused page, fail at once.

Running time is another matter: `--concurrency 3` runs up to three journeys at once, each in its own browser, so a run with several journeys and viewports finishes much sooner. It makes the same model calls, only closer together, so stay at `1` or `2` when the provider rate-limits you.

### Check a new version against saved sites

`--save-site <dir>` also saves every response the site sent and the steps taken. `replay` then audits the same pages again offline, with no network and no AI model, so it costs nothing. It lists findings that are new or gone compared with the saved run:

```bash
npx @analitikisler/ai-tag-debugger run --site https://www.yourshop.com --journey purchase --save-site saved/yourshop
npx @analitikisler/ai-tag-debugger replay saved/*
✗ https://www.yourshop.com (saved/yourshop): 0 new, 1 gone
    - warning duplicate purchase desktop ga4 page_view
```

The first run's findings become the expected ones. When a change is right, for example a false alarm that is fixed, `replay --update` makes the new findings the expected ones. Use it to check a new version of the tool against sites you know, or a site change against its last good run. A saved site is usually a few MB. It leaves out tracking requests, images and video, HttpOnly and login cookies and the cookies the browser sent, authorization headers, form data, and requests with an email or other user data in their address. It still holds the site's pages and scripts, so keep sites you don't own out of public repositories.

### Save the steps and replay them without AI

Every completed run saves the steps each journey took in its run folder, `aitd/<domain>/runs/<id>/steps.json`. A `--scripted --no-ai` run then repeats them for every journey that has no `steps` of its own: it takes the site's newest run that completed the journey, on the same viewport when there is one and on another otherwise, and says which run it is replaying under the journey's `▶` line. So the AI is needed once per journey, and every run after that costs nothing:

```bash
ai-tag-debugger run --site https://www.yourshop.com --journey purchase
ai-tag-debugger run --site https://www.yourshop.com --journey purchase --scripted --no-ai
```

When the site changes and a saved step no longer finds its element, the journey ends as incomplete with a note that says the steps of that run no longer fit; run it with the AI once more and the next replay uses the new steps. A journey that has never completed on the site stops the run before the browser starts. Only runs saved in `aitd/` are replayed from: a run sent elsewhere with `--out` or made over MCP still writes `steps.json`, but the next run doesn't look there. The steps are stored as they were taken, typed values included (an email address typed into a form is in `steps.json` as typed, since a replay has to type it again), so use test data on the journeys and keep the run folder out of version control.

To keep the steps in your repository instead, `--save-steps <file>` writes them into `journeys[].steps` of a config file. It creates the file if it's missing, and it also saves the run's plan when the config has none. The same config then repeats the journey with no AI model and no API key:

```bash
ai-tag-debugger run --site https://www.yourshop.com --journey purchase --save-steps ai-tag-debugger.config.json
ai-tag-debugger run --config ai-tag-debugger.config.json --scripted --no-ai
```

When a journey ran on both viewports, only the first viewport's steps are kept. Run the second command on every deploy to check the same journey without any model calls.

### Accept known findings

`--fail-on` fails the build on every finding at a level. When a finding is known and won't be fixed soon, for example a vendor pixel that fires before consent, a baseline lets later runs fail only on new findings. Run once with `--update-baseline` to write every current finding into a file, look through it, and commit it:

```bash
ai-tag-debugger run --config ai-tag-debugger.config.json --scripted --no-ai --baseline baseline.json --update-baseline
ai-tag-debugger run --config ai-tag-debugger.config.json --scripted --no-ai --baseline baseline.json --fail-on warning
```

The file holds one entry per finding, with a `key` the run matches on (the check, platform, event, journey, viewport and, for missing parameters, which ones) and the rest for whoever reads it. Delete an entry to start failing on it again, or add a `"note"` saying why it's accepted; notes survive the next `--update-baseline`. An accepted finding stays in the report with an "Accepted" label, is left out of the counts and the AI explanation, and doesn't count toward `--fail-on`. After the counts, the run prints how many findings were accepted and how many baseline entries are stale, that is no longer seen, so the file can be trimmed. A problem accepted on some viewports or journeys only is reported as partially accepted and still counted, and a baseline written for another site prints a warning. `"baseline": "baseline.json"` in the config, relative to the config file, saves passing the option; the MCP `run_audit` tool takes `baseline` too.

## Configure your site

`ai-tag-debugger.config.json`:

```json
{
  "site": "https://staging.yourshop.com",
  "plan": "measurement-plan.json",
  "gtm_container": "GTM-XXXX_workspace.json",
  "viewports": ["desktop", "mobile"],
  "journeys": [
    {
      "id": "checkout",
      "goal": "Accept cookies, add any product to the cart and complete checkout using the test payment method."
    }
  ]
}
```

| Field | Meaning |
|---|---|
| `site` | Base URL. Use staging when you can. |
| `plan` | Measurement plan: a file path or an inline object (below). Optional with ready-made journeys. A run with `--against` uses that plan instead. |
| `gtm_container` | Optional GTM container export (Admin → Export container). Each broken event then names the tag that sends it and the trigger it fires on (or says no tag sends it), and says whether that trigger fired in the journey and why not (paused tag, no push with the event, a failed condition with the value seen, a blocking trigger, denied consent), evaluated from the captured dataLayer without an AI model. |
| `viewports` | `desktop` and/or `mobile`. |
| `concurrency` | Default `1`. How many journeys (and consent scenarios) run at once, each in its own browser, up to `8`. Same as `--concurrency`. |
| `journeys` | Optional when you pick ready-made journeys with `--journey`, describe one with `--goal`, or check against a plan with `--against`. |
| `journeys[].goal` | What the AI should do, in plain language. |
| `journeys[].start` | Optional start path (default `/`). |
| `journeys[].steps` | Optional fixed steps for `--scripted` runs: `{ "action": "click", "selector": "#add-to-cart" }`. Without them, `--scripted` repeats the steps of the site's last completed run of the journey. |
| `allowed_hosts` | Other hosts journeys may visit, e.g. `["checkout.payments-provider.com"]` for a hosted checkout. The browser otherwise stays on the `site` host and its subdomains. Same as `--allow-host`. |
| `allow_private_network` | Default `false`. When the site and its `allowed_hosts` are all on the public internet, the browser refuses `localhost` and private network addresses, so a page can't reach into the network the tool runs in. Set to `true` if the public site's pages must reach one (a local mock of a payment or tag server, for example). A site that is itself local or private is audited as before. Same as `--allow-private-network`. |
| `session_file` | A session saved with `aitd login`, so every journey starts logged in: `"saved"` for the site's own, or a file path. See [Logging in](#logging-in). |
| `connect` | Your own Chrome's debugging address, e.g. `http://127.0.0.1:9222`: each journey runs in a fresh window of it. See [Using your own Chrome](#using-your-own-chrome). |
| `providers` | Tracking platforms to check, e.g. `["ga4", "meta"]`. Default `["ga4", "google_ads", "meta", "tiktok"]`, plus any other platform the site sends to while this is unset. Same as `--platforms`. |
| `detect_providers` | Whether any other known platform the site sends to is checked too. Default: `true` while `providers` is unset, `false` once it lists platforms. Set it to `true` to keep detection on next to your own list. `--platforms` on the command line turns it off for that run. |
| `campaign_checks` | Default `true`. Each run opens the first page like an ad click (UTM parameters, `gclid`, `fbclid`, or the ones already in the start address) and checks they survive redirects and reach the hits. Set to `false` to open the plain address. |
| `block_hits` | Default `true`. Set to `false` to let hits reach your real endpoints. |
| `consent_scenarios` | Default `true`. Set to `false` to skip the [consent scenarios](#consent-scenarios), which visit the start page once per consent choice. |
| `baseline` | Optional path, relative to the config file, of a baseline of accepted findings. Same as `--baseline`. See [Accept known findings](#accept-known-findings). |
| `language` | Report language, `en` (default) or `tr`. Same as `--lang`. |
| `keep_bodies` | Default `false`. Set to `true` to store tracking requests as sent, without redacting user data. Same as `--keep-bodies`. |
| `branding` | Default `true`. Set to `false` to leave the Analitik İşler logo and the "Generated by ai tag debugger · analitikisler.com" line out of the reports. Same as `--no-branding`, or `branding: false` on the MCP `finish_audit` and `run_audit` tools. |
| `report` | Optional white label: `{ "name": "Acme", "logo": "logo.png", "color": "#0a7d5a", "pdf": true }`. `logo` (PNG, JPG, WebP, GIF or SVG, up to 512 KB, relative to the config file) and `name` replace the Analitik İşler branding in the HTML report (a small "by ai tag debugger" logo and credit stay); `color` sets the accent color; `pdf: true` also writes `report.pdf` next to `report.html`. |
| `provider` | Optional: `anthropic`, `openai`, `gemini`, `vercel`, `cloudflare` or `openai-compatible`. Same as `--provider`. |
| `base_url`, `model` | Optional: the API address and model id, e.g. for `openai-compatible`. Same as `--base-url` and `--model`. |
| `notify` | Optional alerts after each saved run: `slack` (a webhook URL, or `true` to read `SLACK_WEBHOOK_URL`) and `email` (an address or a list). See [Alerts](#alerts). |

The config and the plan are checked as soon as they are read, before the browser starts. An error names the field and, for a fixed choice, the allowed values, for example `viewports[1]: must be one of desktop, mobile (got "tablet")` or `journeys[0].steps[2].action: must be one of goto, click, fill, select, scroll, wait`. A key the tool does not know is ignored with a warning that suggests the closest one (`Unknown key "viewport" ... Did you mean "viewports"?`), so an extra note in the file does not stop a run. Plans saved by `aitd plan` and imported from a spreadsheet get the same check.

### Alerts

After each saved run, `notify` sends the "Changed since last run" diff to your team, so a change on the site reaches you without opening a report:

```json
"notify": {
  "slack": "https://hooks.slack.com/services/...",
  "email": ["team@example.com"]
}
```

- **Slack** takes the webhook URL. `"slack": true` reads it from the `SLACK_WEBHOOK_URL` environment variable instead, so the URL stays out of the file.
- **Email** takes one address or a list. Mail goes through the server in `SMTP_URL`, for example `smtps://user:password@mail.example.com:465`. `SMTP_FROM` sets the sender (default: the first recipient). Use `smtps://`, which encrypts the connection from the start. STARTTLS isn't supported, so a plain `smtp://` URL would send everything unencrypted: with a user and password in it, it is refused, unless the server is on this computer. A webhook address in the config is a secret: prefer `"slack": true` with `SLACK_WEBHOOK_URL`. Either way, `notify` is left out of `capture.json` and of saved sites.

An alert goes out only for a saved run (not one sent to `--out`) that has an earlier run to compare with, and only when something changed since. The subject carries the verdict first, then the counts and the headline: `shop.example: Fail · 2 new problems · purchase tracking is broken on mobile`. The body repeats the verdict line, then lists what was fixed (with what it *was*) and what is new, each new item with its severity and owner, then the trend line with its sparkline, the flapping problems, and "Still open after N runs" when a problem reaches 5, 10, 20 runs open (then every 10), so the same open list does not repeat in every message:

```
shop.example
Verdict: Fail · purchase tracking is broken on mobile · score 25/100
1 problem fixed, 1 new problem. Compared with run 2026-10-15_1000, by health findings (2026-10-16_1000).
- Fixed: GA4 page_view (was: Sent before consent)
- New: Meta Purchase · Broken · "Purchase" was sent without "value". · Developer
Trend over 5 runs (2026-10-12 → 2026-10-16): worsening. Now 2 broken · 1 risk · 0 warning; 3 runs ago 0 broken · 1 risk · 0 warning. `▃▃·▅█`
```

The trend never triggers an alert on its own. If a channel fails, the run prints why and carries on. The exit code still follows `--fail-on`.

## CLI

```
aitd "<sentence>" [-y]
aitd plan --site <url> [--topic <name>] [--headed] [--provider <name>] [--model <id>] [--base-url <url>] [--max-steps <n>]
          [--allow-host <host>] [--connect <url>] [--lang en|tr] [--no-branding] [--data-dir <dir>] [--allow-private-network]
aitd plan list --site <url> [--data-dir <dir>]
aitd plan import <file> --site <url> [--data-dir <dir>]
aitd plan export <plan> --site <url> [--format xlsx|csv] [--data-dir <dir>]
aitd run --site <url> (--against <plan> | --journey <id> | --goal "<text>") [--config <file>] [--events <names>]
         [--max-steps <n>] [--viewport desktop|mobile] [--concurrency <n>] [--platforms <list>] [--data-dir <dir>]
         [--provider anthropic|openai|gemini|vercel|cloudflare|openai-compatible] [--model <id>] [--base-url <url>] [--lang en|tr] [--headed]
         [--fail-on broken|risk|warning|never] [--baseline <file>] [--update-baseline]
         [--scripted] [--no-ai] [--save-site <dir>] [--save-steps <file>] [--session saved|<file>] [--connect <url>]
         [--allow-host <host>] [--keep-bodies] [--no-branding] [--yes] [--allow-private-network]
aitd replay <dir>... [--update] [--out <dir>]
aitd mcp [--http] [--port <n>] [--host <addr>] [--token <secret>] [--public-url <https url>] [--reports <dir>]
         [--allow-private-network] [--allow-live] [--allow-plan] [--provider <name>] [--model <id>] [--base-url <url>]
aitd models [--provider <name>] [--base-url <url>]
aitd login --site <url> [--save <file>] [--allow-host <host>] [--allow-private-network] [--data-dir <dir>]
aitd doctor [--site <url>] [--data-dir <dir>]
aitd history --site <url> [--limit <n>] [--json] [--lang en|tr] [--data-dir <dir>]
```

`aitd` is a short alias for `ai-tag-debugger` and takes the same commands and options. Run `aitd <command> --help` for the essential options of each command.

### All options

| Option | Commands | Meaning |
|---|---|---|
| `--site <url>` | plan, run, login, doctor, history | The site. Required for `plan`, `login` and `history`; for `run`, needed unless `--against` or the config gives it. `doctor` only checks that the address is http(s) and its host resolves. |
| `--against <plan>` | run | Check against a plan: `latest` (or `last`), `first`, a plan ID, or a path to a plan file or folder. |
| `--journey <id>` | run | A ready-made journey (repeatable). |
| `--goal "<text>"` | run | A journey in plain language (repeatable). |
| `--config <file>` | run | Take the site, journeys and plan from a config file. |
| `--events <names>` | run | Only check these events, e.g. `purchase,add_to_cart`. |
| `--viewport <name>` | run | `desktop` or `mobile` (repeatable). |
| `--concurrency <n>` | run | How many journeys to run at once, each in its own browser: `1` (default) to `8`. Side by side, each journey's log lines start with `[journey/viewport]`, and `--headed` opens that many browser windows. Same as `concurrency` in the config. |
| `--platforms <list>` | run | Platforms to check, e.g. `ga4,meta`. `--providers` is its old name and still works. |
| `--max-steps <n>` | plan, run | The most AI steps per journey (default 25 for `plan`). |
| `--lang <code>` | plan, run, history | Report language: `en` or `tr`. For `plan` (and `plan import`), the language of `plan.html`; for `history`, the language of the trend lines. |
| `--fail-on <level>` | run | Exit with 1 at this level: `broken` (default), `risk`, `warning` or `never`. |
| `--baseline <file>` | run | A file of accepted findings. They are still reported, but don't count toward `--fail-on`. See [Accept known findings](#accept-known-findings). |
| `--update-baseline` | run | Write every finding of this run into the baseline file after the run, creating it if needed. |
| `--headed` | plan, run | Show the browser window. |
| `--provider <name>`, `--model <id>` | plan, run, mcp, models | The AI provider and model. Default: whichever API key is set. For `mcp`, the ones `make_plan` and `run_audit` use. `aitd models` lists the IDs. |
| `--scripted` | run | Replay each journey's fixed steps, with no AI navigation. A journey without steps repeats those of the site's last completed run. |
| `--no-ai` | run | No AI model at all. Implies `--scripted`. |
| `--save-site <dir>` | run | Save the site's responses for `replay`. |
| `--save-steps <file>` | run | Write the steps each journey took into a config file. |
| `--data-dir <dir>` | plan, run, login, mcp, doctor, history | Where `aitd/` (plans, runs and saved login sessions) is kept. Default: `./aitd`. For `mcp`, where the server finds saved plans, runs and sessions and saves the plans it drafts. Replaces `run --out`. |
| `--limit <n>` | history | How many of the site's newest runs the trend reads. Default: 30. |
| `--json` | history | Print the trend series, the finding timeline and the journey stability as JSON instead of text. |
| `--format xlsx\|csv` | plan export | The spreadsheet format. Default: `xlsx`. |
| `--update` | replay | Make this replay's findings the expected ones. |
| `--out <dir>` | replay | Where to write the replay reports. For `run`, `--out` is the old way to choose where a run is written; it still works and prints a note, but `--data-dir` is the one to use. |
| `--base-url <url>` | plan, run | The API address for an OpenAI-compatible provider. |
| `--allow-host <host>` | plan, run, login | Another host the browser may visit (repeatable), such as a hosted checkout or a single sign-on page. Same as `allowed_hosts`. |
| `--allow-private-network` | run, plan, login, mcp | Let a public site's pages reach `localhost` and private network addresses. Same as `allow_private_network`; on `mcp --http` it lifts the server's block. |
| `--topic <name>` | plan | Draft a plan for one kind of event only: `custom-events`, `ecommerce`, `forms` or `consent`. |
| `-y`, `--yes` | a sentence, run | Don't ask: run the command a sentence turns into, and save the plan a first run learns. |
| `--session saved\|<file>` | run | Start every journey logged in, from the session `aitd login` saved (`saved`) or a session file. Same as `session_file`. See [Logging in](#logging-in). |
| `--save <file>` | login | Where `aitd login` saves the session (default `aitd/<domain>/session.json`). |
| `--connect <url>` | run, plan | Run in your own Chrome, started with a debugging port, e.g. `http://127.0.0.1:9222`. Same as `connect`. See [Using your own Chrome](#using-your-own-chrome). |
| `--keep-bodies` | run | Store tracking requests as sent, without redacting user data. |
| `--no-branding` | plan, run | Leave the logo and credit line out of the reports and `plan.html`. |
| `--http`, `--port`, `--host`, `--token`, `--public-url`, `--reports`, `--allow-private-network`, `--allow-live`, `--allow-plan` | mcp | See the MCP section below. |

Removed in 0.10.0: `plan --from`, `plan --out` and `plan --force`. Drafting a plan always saves a new folder, and a removed flag prints what to run instead.

The exit code is `1` when findings reach `--fail-on` (default `broken`) or a journey did not finish, so it can gate a deploy. Findings accepted in a [baseline](#accept-known-findings) don't count. See [`examples/github-actions/ai-tag-debugger.yml`](examples/github-actions/ai-tag-debugger.yml) for running it after every deployment.

**Test results in CI.** Every run also writes `junit.xml`, where each journey is a test suite and each finding a test case, failed when it reaches `--fail-on`, so GitHub Actions, GitLab and Jenkins show the findings as test failures. In GitHub Actions, upload it and hand it to a JUnit reporter action:

```yaml
      - run: aitd run --config ai-tag-debugger.config.json --data-dir tracking-report
      - uses: actions/upload-artifact@v7
        if: always()
        with:
          name: junit
          path: tracking-report/**/junit.xml
      # Optional: any JUnit reporter action turns the file into annotations on the run.
      - uses: dorny/test-reporter@v2
        if: always()
        with:
          name: tracking
          path: tracking-report/**/junit.xml
          reporter: java-junit
```

In GitLab, point `artifacts: reports: junit:` at the same path. Next to it, `summary.json` holds the counts, the verdict (`status`: `fail`, `attention` or `pass`, and the `headline` key such as `fail_broken`), the data quality `score` (0 to 100), the trend `direction` over the saved runs, the journeys, every finding (check, severity, platform, event, journey, viewport, title, message), the run folder's name as `run` and the names of the other files as `files`, relative to that folder, so a script can read the result without parsing `capture.json`, and nothing in it depends on the machine the run was made on:

```sh
jq '.counts.broken' aitd/example.com/runs/*/summary.json
jq -r '.verdict.status + " " + (.score | tostring)' aitd/example.com/runs/*/summary.json
```

**Scheduled runs.** To audit on a timer instead of after each deploy, use [`examples/github-actions/scheduled-run.yml`](examples/github-actions/scheduled-run.yml) (weekly by default, with a cron line you can change). It saves the history between runs in a cache, so "Changed since last run" keeps working on a fresh runner. On your own server, [`examples/cron/`](examples/cron) has a script and a crontab line that do the same.

Output:

- `report.html`: one file, one screen at a time. A collapsible rail on the left lists seven sections; every section, filter and card has its own URL you can bookmark or share, and a link from one section opens the right card in another (a finding's "Where" chip opens that hit in its step).
  - **Summary**: the data quality score as a ring, coloured red below 50, olive to 89 and teal from 90, the verdict and its headline, up to three lines saying what cost the points (none for a perfect score), status chips that open the findings filtered by severity, and six cards about the run: vendors checked, journeys with the platforms seen on each, events checked, consent, the AI provider and the run itself.
  - **Findings**: a filter bar (severity, owner, platform, journey, viewport, search) over three groups: failed, unverified and passed. Every row starts collapsed and opens into **Evidence**, **Fix**, **Where** and **Verify** tabs: the impact, the likely cause, the evidence with missing parameters marked, numbered fix steps, the steps where it happened, and the tools to check the fix in, such as Tag Assistant, GA4 DebugView, Meta Test Events or TikTok Pixel Helper. **Changed since last run** sits above the groups when the site has an earlier run.
  - **Journeys**: one journey and viewport at a time. The steps on the left, named after the pages ("Open Home", "Add to cart") and grouped by page, with the hits each step produced; the selected step on the right with **Hits**, **Data Layer**, **Network requests** and **Cookies** tabs. Each hit shows its event, key parameters and consent state, and opens into the decoded parameters, item cards and the raw request. A batched GA4 request shows each of its events. It opens on the first step with a problem.
  - **Consent**: one line per platform with what it received before a choice, after accept and after reject, the Consent Mode default and updates with their timing, and the [consent scenarios](#consent-scenarios) table.
  - **Coverage**: whether each planned event was sent on each journey, with the parameters it still needs, conversion integrity, and, with `--against`, the [Plan vs. site](#plan-vs-site) buckets.
  - **Inventory**: the [tag inventory](#tag-inventory), one line per platform, opening into its hosts, pages and cookies, and the [Google containers](#google-containers) with how each reached the page.
  - **Run**: the facts of the run (site, version, AI provider and model, plan, journeys, viewports, platforms, timing, files) and, when the site has earlier runs, the **Trend**.

  Every card starts collapsed except the Summary; each section has Expand all and Collapse all. The page carries one small script, allowed by its hash in the page's Content Security Policy, for the rail, the filters, the tabs and the deep links; without JavaScript the sections stack into one document, which is also the print layout. Keyboard: `[` folds the rail, `1`–`7` jump to a section. The logos are embedded, so nothing is loaded from the internet. `--no-branding` leaves out the Analitik İşler logo and credit line.
- `timeline.csv`: the same timeline as one row per hit, dataLayer push and network call, ready for Excel or Google Sheets.
- `report.md`: the report in Markdown for a pull request comment, a Slack message or a mail, a little over 100 lines and under 8 KB for a four-journey run. Its title is the verdict (`# shop.example: purchase tracking is broken on mobile`), then one meta line, the status with the data quality score, and the counts. Then, in this order: **Changed since last run** and **Trend** (when the site has earlier runs), **Plan vs. site** (with `--against`), **Priorities** (the to-do list per owner: Developer, Tag Manager, Marketing), **Findings** (up to five full blocks with Where, Impact, Cause, Evidence, Also fine on, Owner, Fix, How to verify and a link into `report.html`; the rest one line each under *Also*), **Consent** (the Consent Mode timing sentence and the scenario table with a reason in every cell), **What passed**, **Journeys** (one row per run, then only the steps that carry a problem), **Not checked** (what the run could not judge, with the config key that enables it), the **Tag inventory** and **Google containers**. The per-hit timeline is not in the file; `timeline.csv` has it.
- `capture.json`: everything captured, for your own analysis, including the tool `version`, the `ai` provider and the computed `metrics` (verdict, score, plan coverage, funnel, platform parity, consent compliance, conversion integrity, timing, priorities).
- `plan-check.json`: with `--against`, one entry per planned event with its bucket.
- `junit.xml`: the findings as JUnit test results, one suite per journey and viewport, for CI systems to show as test failures (see above).
- `summary.json`: the counts, verdict, score, trend direction, journeys, findings and file names of the run in one small file for scripts.
- `plan.html` (in the plan's folder): a readable page of the plan's events, parameters and user properties.

Reports end with a credit line, "Generated by ai tag debugger · analitikisler.com", where the domain is a plain link (no images, no tracking, and no referrer, so report URLs aren't leaked). `--no-branding` removes it along with the logo.

Use `--lang tr` for a Turkish report. Finding texts, headings, and the model's explanations and fixes are all written in Turkish, and the agent describes its steps in Turkish too.

## Use it from your AI chat app (MCP)

`aitd mcp` starts a [Model Context Protocol](https://modelcontextprotocol.io) server. Your chat app's model then runs the audit itself: you ask "check the tracking on the checkout of staging.myshop.com" and it opens the browser, clicks through, and explains the findings in the chat. No API key is needed, because the app's own model does the thinking.

Tools the server offers:

| Tool | What it does |
|---|---|
| `make_plan` | Drafts a tracking plan for a site (what should be tracked), the same as `aitd plan --site`. Pass `topic` (`custom-events`, `ecommerce`, `forms`, `consent`) to limit it to one kind of event. The plan is saved and its ID can be given as `against` to `finish_audit`. It uses the AI provider configured on the computer that runs the server and takes a few minutes. On a local server, `model` picks one from `list_models` and `ai_provider` another provider that is set up. A server reached over HTTP offers it only when started with `--allow-plan`. |
| `list_models` | Lists the AI models your provider key can use right now, newest first, as the provider lists them. They are for `make_plan` and for `run_audit` with `scripted: false`; an audit in the chat is run by the chat app's own model, which you choose in the app. Local servers only. |
| `what_changed` | Returns only the "since last run" diff for a site: the problems fixed and the new ones in its newest saved run (`aitd run`) compared with the run before. No browser and no AI. Pass `language` for a Turkish answer. |
| `start_audit` | Opens a fresh browser on a URL and starts recording all tracking. Pass a ready-made journey (`purchase`, `sign_up`, …) to get its goal and expected events, and `providers` to choose the platforms to check. The assistant asks you which platforms to check first. `live: true` lets the tracking requests through to the site's real accounts, to check them in GA4 Realtime or DebugView, Meta Events Manager or Tag Assistant; the test traffic then shows in the site's reports, and the results and the report say the run was live. Over HTTP the server needs `--allow-live` for it. The first page opens the way an ad click does, with test campaign parameters (`utm_source=aitd`, `gclid=aitd-gclid`, `fbclid=aitd-fbclid`, …), so `finish_audit` checks that they survive redirects and reach the hits; `campaign: false` opens the URL as given, and `campaign: {"utm_source": "newsletter", "gclid": "test123"}` uses your own values. A test account set on the server's computer is used through its placeholders, and `session: "saved"` starts from the session `aitd login` saved (local servers only); see [Logging in](#logging-in). `connect` runs it in a fresh window of your own Chrome (local servers only; see [Using your own Chrome](#using-your-own-chrome)). `viewport` is `desktop` (default) or `mobile`, and `allowed_hosts` names other hosts the journey may visit, such as a hosted checkout. |
| `browser_action` | One click, fill, select, goto, scroll or wait. Returns the step number, the page and the tracking hits that step sent, each with an `[h]` number, its consent (from `gcs`, and `gcd` for `ad_user_data` and `ad_personalization`) and the ids and flags GA4 sends with it (`cid`, `sid`, `gcs`, `gcd`, `_fv`, `_ss`, `_nsi`, …), its dataLayer pushes (Consent Mode commands in full as `key=value`, page addresses never cut) and the calls it read no event from, such as Consent Mode pings with their `gcs`, `gcd` and click ids (`gclid`, `gclid=0 (redacted)` when ads data redaction blanks it, `gclaw` from `_gcl_aw`), and the cookies the step added, changed or removed, by name, with the GA4 client id and whether `_gcl_aw` and `_fbc` hold the landing click ids when that changes. A page_view that arrives during a later wait or scroll is listed on the step that loaded its page, marked late. The page view is compact by default, since long sessions lose their oldest results: up to 40 elements above or below the screen, and the page text or element list replaced by a note when they haven't changed since the last view. Pass `detail: "full"` for everything. |
| `get_page` | Shows the current page, in full: every element and the whole page text. `detail: "compact"` gives the shorter view `browser_action` returns. |
| `get_hit` | Shows one hit in full, by its `step` and `[h]` number: every parameter its request carried, its place in a batched request, where it was sent, and `gcd` decoded per consent signal (default and update). |
| `get_step` | Shows what an earlier `step` captured again, as `browser_action` showed it, including a page_view that came late and was added to it. |
| `finish_audit` | Checks everything against your measurement plan (JSON), a saved one given as `against` (`latest`, `first`, a plan ID, or on a local server a path), or the ready-made journey's events, optionally only the `events` you name, and writes the full HTML report with the timeline. The site comes from the audit. The result ends with a compact JSON timeline, one entry per step: the hits with their consent, consent commands, other tracking calls, the Google tag's consent when it changed, and the cookies and ids that changed. `completed` and `note` say whether and how the journey reached its goal, `language` is the report language (`en` or `tr`), and `branding: false` leaves the logo and credit line out. |
| `consent_matrix` | Opens a site's start page like an ad click once per consent choice (no choice and on to the next page, accept all, reject all, analytics only), each in a fresh browser, and returns which tags sent after each choice and the [consent matrix](#consent-scenarios). `campaign` takes the campaign parameters to check (as in `start_audit`), `concurrency` how many choices run at once (default 2, at most 4), `providers` the platforms to count, `allowed_hosts` other hosts the pages may load from, and `language` the language of the answer. It takes from a few seconds to a couple of minutes, depending on the site. |
| `get_containers` | Lists every GTM container and Google tag the open audit's pages loaded so far, with how each reached the page (see [Google containers](#google-containers)), its dataLayer, host, GTM environment and the step it loaded at, as text and JSON. |
| `get_widgets` | Lists every embedded third-party widget the open audit's pages had so far (see [Embedded widgets and iframes](#embedded-widgets-and-iframes)): where it was embedded, its containers, the tracking it sent to its own accounts and to the site's, its own dataLayer events, and the events that never reached the site's accounts, as text and JSON. |
| `get_report` | Reads a report this server wrote, by the name `finish_audit` or `run_audit` gave: `part` `markdown` (default, `report.md`), `summary` (`summary.json`), `timeline` (the JSON timeline of every journey, with the containers each step loaded) `containers` (every Google container with how it reached the page, as JSON) `widgets` (every embedded widget with its tracking and dataLayer events, as JSON) or `messages` (every event an iframe posted to the page, with what the page did next, as JSON). Only this server's own reports, over HTTP too. |
| `run_audit` | Runs a config file end to end. With `against`, it checks the run against a saved plan and, when the config has no journeys, walks the journeys derived from that plan. `concurrency` runs that many journeys at once, each in its own browser (default 1), and `baseline` names a file of accepted findings written with `--update-baseline` (default: the config's `baseline`; see [Accept known findings](#accept-known-findings)). `scripted` (default `true`) replays each journey's fixed steps without an AI model; `scripted: false` lets the AI provider set up on the server's computer browse, and so does naming a `model` (see `list_models`) or an `ai_provider`. `providers` chooses the platforms to check and `language` the report language. Local servers only: it is not offered over HTTP. |

`against` takes the same values as the CLI's `--against`. Over HTTP it takes only `latest`, `first` or a plan ID, never a path. Plans are the ones saved by `aitd plan --site <url>` or by `make_plan`. Ask for a plan when you want to know what to track, and for an audit when you want to know what the site sends.

The browser runs on the computer where the server runs, so it can reach your staging and `localhost` sites. Tracking requests are answered locally as usual.

### Apps that start a local server: Claude Desktop, Gemini CLI, Cursor, VS Code, Claude Code

Add the server to the app's MCP config. For Claude Desktop that is Settings → Developer → Edit Config (`claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "ai-tag-debugger": {
      "command": "npx",
      "args": ["-y", "@analitikisler/ai-tag-debugger", "mcp"]
    }
  }
}
```

The browser (Chromium) downloads itself the first time you run an audit, about a minute, one time. To get it ahead of time: `npx -y playwright@1.65.1 install chromium`.

One-click and one-line setup:

- **Claude Code, as a plugin:** `/plugin install ai-tag-debugger --marketplace analitikisler/ai-tag-debugger` adds the server and a skill that walks Claude through an audit; [plugin/README.md](plugin/README.md) lists everything it runs, fetches and writes. The plugin starts the exact version it was released with.
- **Claude Code:** `claude mcp add ai-tag-debugger -- npx -y @analitikisler/ai-tag-debugger mcp`
- **Cursor:** [Add to Cursor](https://cursor.com/en/install-mcp?name=ai-tag-debugger&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsIkBhbmFsaXRpa2lzbGVyL2FpLXRhZy1kZWJ1Z2dlciIsIm1jcCJdfQ==)
- **VS Code:** [Install in VS Code](https://insiders.vscode.dev/redirect/mcp/install?name=ai-tag-debugger&config=%7B%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22%40analitikisler%2Fai-tag-debugger%22%2C%22mcp%22%5D%7D), or `code --add-mcp '{"name":"ai-tag-debugger","command":"npx","args":["-y","@analitikisler/ai-tag-debugger","mcp"]}'`
- **Claude Desktop, Gemini CLI and others:** the JSON block above. Gemini CLI uses the same `mcpServers` block in `~/.gemini/settings.json`.

Restart the app, and the ai-tag-debugger tools appear. If the app can't find `npx`, use its full path (`which npx`, for example `/opt/homebrew/bin/npx` on a Mac with Homebrew). Reports are written to `~/ai-tag-debugger-reports`.

Running from a clone instead? Use `"command": "node"` and `"args": ["/path/to/ai-tag-debugger/src/cli.js", "mcp"]`.

### Apps that connect to a URL: ChatGPT, Gemini

These apps connect to MCP servers over HTTPS (in ChatGPT, through developer mode connectors, depending on your plan). Start the server in HTTP mode and expose it with a tunnel:

```bash
cloudflared tunnel --url http://localhost:8787     # or: ngrok http 8787; note the https address it prints
npx -y @analitikisler/ai-tag-debugger mcp --http --port 8787 --public-url https://<your-tunnel-address>
```

The server prints a URL with a random secret path, like `https://<your-tunnel-address>/mcp/<secret>`. Add that URL as a connector in the app. Anyone with the URL can use the browser on your machine, so keep it private and stop the server when you're done. A secret of your own (`--token`, or the `AITD_MCP_TOKEN` environment variable, which keeps it out of the process list) must be at least 16 characters. `--host <addr>` changes the address the server listens on (default `127.0.0.1`), and `--reports <dir>` where finished audits write their reports (default `~/ai-tag-debugger-reports`).

Report links are made to be passed on, so they don't carry that secret: with `--public-url`, a finished audit links to `https://<your-tunnel-address>/reports/<report key>/<audit>/report.html`. The report key is derived from the secret, opens reports and nothing else, and stays the same for as long as you keep the same `--token`.

In HTTP mode, the server is more locked down than locally:

- It doesn't read measurement plans or configs from your disk (pass the plan as JSON text in the chat, or name a saved plan with `against: latest`, `first` or its ID), and `run_audit` isn't offered. It serves only the report files (`report.html`, `report.md`, `timeline.csv`) in its reports folder, earlier audits' included.
- `make_plan` isn't offered either, unless you start the server with `--allow-plan`: drafting a plan spends the AI provider key set on your computer, and anyone with the URL could ask for one. The model stays yours to choose too, with `aitd mcp --model`: `list_models` and the `model` parameter are for local servers.
- It offers no [test account](#logging-in), whatever `AITD_LOGIN_*` is set to, and never uses a saved login session.
- It runs four browsers at most, counting open audits, audits still starting, consent comparisons and plans. A request past that is refused until one ends.
- The browser opens only `http` and `https` pages, and refuses `localhost` and private network addresses (such as `192.168.x.x` or `169.254.169.254`), so the URL can't be used to look into your network. All browser traffic, WebSockets included, goes through a small built-in proxy that resolves each host once and connects only to the address it checked, so a DNS answer that changes mid-audit can't get around the check. To audit a local staging site this way anyway, start the server with `--allow-private-network`.
- Tracking requests are answered inside the browser, so audits never reach the audited site's accounts. `start_audit` with `live: true` lets them through only when the server was started with `--allow-live`.
- Audits left open for 15 minutes are closed, and request bodies are limited to 1 MB.

A hosted server, so you don't need a tunnel, is part of the [Analitik İşler](https://analitikisler.com) Cloud version.

## Chrome extension (preview)

**ai tag debugger** (the Chrome extension) records a site's tracking while you browse it yourself, in your own Chrome, and runs the same checks as the CLI when you stop. Use it for what is quicker by hand: a logged-in area, a checkout with a real test card, a page the AI can't reach, or a quick look before a release. No AI model is involved; the checks are the CLI's deterministic ones, and nothing leaves your browser unless you export it.

It is not in the Chrome Web Store yet. To load it from source:

```bash
npm run extension   # copies the shared checks and report code into extension/core/
```

Then open `chrome://extensions`, turn on Developer mode, choose **Load unpacked** and pick the `extension/` folder. Click the toolbar icon to open the side panel.

1. Open your site. A short tour shows on first use. In setup, pick the platforms you are testing (the ones found on the page are marked "on page"; the others are still recorded, behind the "Not selected" filter), optionally a measurement plan (`measurement-plan.json`) and a Tag Manager container export, then press **Start recording**. The page reloads, so the first page's tags are recorded too; the platforms, the plan and the container are kept per site.
2. Options: reload the page when recording starts (on by default), and clear the site's cookies first to test as a first-time visitor.
3. Browse. Each page load and single-page-app route is a step; type a name and press **Mark step** to name the next moment, such as "Add to cart". Hits show as they land, page by page, with their parameters, decoded GA4 items and consent; a request that failed or got a 503 is marked, others are not. One your own ad blocker stopped is marked "blocked" and is not counted against the site. The panel stays with the recorded site while you look at other tabs. dataLayer pushes are recorded from the first one, with or without a GTM container.
4. Press **Stop**. The score, verdict and findings appear under **Findings**; **Show hit** jumps to the hit a finding is about, and **Open full report** shows the same HTML report the CLI writes, in English or Turkish. **Start over** goes back to setup, keeping the recording in History unless you untick it.

| Panel control | What it does |
| --- | --- |
| Start recording / Stop / Start over | Starts and stops recording the current tab, and goes back to setup (Alt+R, Alt+N). |
| Platforms | The platforms checked and shown, chosen in setup and kept per site. |
| Measurement plan | A plan file to check against, kept per site. Without one, the checks run plan-free. |
| Tag Manager container | A container export (Admin → Export Container), kept per site, or **Read GTM-… from the site**, which downloads the published container the page itself loads and reads it with no export. A published container holds no names, so its tags are named by what they do. Each dataLayer push then lists the tags it should have fired and the condition that stopped the others, and findings name the tag behind the event. Worked out from the container and the pushes, not watched in the page. |
| Keep test hits out of the real accounts | Records and checks every hit but answers it in your browser, so a test order never reaches GA4 or the ad platforms, as in a CLI audit. Covers the recorded tab until you press Stop. Delivery errors and the server container are not checked, cookies those servers would set are not set, and a hit sent by the site's service worker is not held back; the report then says hits reached the real accounts. **Let GA4 hits through** sends the hits that go straight to Google, for DebugView, and still holds back the ad platforms. |
| Show GA4 hits in DebugView | Marks the GA4 hits the recorded tab sends straight to Google (`_dbg=1` and `ep.debug_mode=true`), so GA4's DebugView lists them as you browse, with nothing to change on the site. The recording keeps each hit as the site sent it. The hits still count in the reports unless the property filters out developer traffic. Works with **Let GA4 hits through**; hits sent through a server container are not marked. |
| Block the platforms you did not select | Stops the scripts and hits of the platforms you left out, in the recorded tab until you press Stop, to test one platform alone or see how the site works without the others. Google's scripts still load, since GA4 and Google Ads share them; only the hits are stopped. A platform behind your own server container or proxy is not recognised by its address and is not blocked. |
| Browse with Global Privacy Control | Tells the site that the visitor does not want their data sold or shared: the `Sec-GPC` header on every request of the recorded tab, and `navigator.globalPrivacyControl` in the site's pages. Ad hits sent all the same, without Google's `rdp` or `npa` or Meta's Limited Data Use, are listed (`gpc_ad_hits`, info), since only some US states require a site to act on it. |
| Mark step | Starts a named step, so findings say where things happened. |
| Events, dataLayer, Consent, Findings, History | The hits page by page (filter by platform and by where they were sent; open a row for its labelled parameters, user properties, items, consent and request, or every parameter with an explanation, or the raw request), the dataLayer pushes and the hits each one fired, with the container's tags when you loaded its export (gtm.* events hidden by default), the consent state and whether tags respected it, the checks' result, and the site's past recordings. |
| Theme | System, light or dark. |
| Language | The panel's and report's language: English or Turkish. Follows Chrome's language at first. |
| Mask personal data on screen | Hides emails, phone numbers and user IDs in the panel, for screen sharing. |
| Export capture.json / report.html / timeline.csv / HAR | Downloads the run, the report, every hit, push and request as a spreadsheet, and the tracking requests as a HAR file for developer tools and proxies, all redacted. The HAR has addresses, bodies, times and statuses; headers and answers are not recorded. |
| Recordings | The last 20 recordings of the site, kept in this browser. |
| Open a HAR file | Under **History**: checks a session saved in another browser's developer tools, from a phone through a proxy such as Charles, or by a colleague. Only page addresses and tracking requests are read; the file's cookies, headers and answers are not kept. A HAR holds no dataLayer, cookies or consent commands, so the checks that need them are left out. |
| Compare | Compares the open recording with an earlier one of the site, from **Findings** or **History**: events no longer sent (told apart from pages you did not open this time), lost parameters, and problems that are new or gone. |
| Grant all / Deny all | Under **Consent** while recording a site with Google Consent Mode: sends Google's tags the update the banner would send, on the current page. It doesn't test the banner itself, and the recording says so. |
| Send a test push | Under **dataLayer** while recording: makes one dataLayer push of your own, written as JSON. **Edit and resend** starts from a push the site made. Its hits go to the real accounts unless test mode is on, and the recording says the push was yours. |
| Copy as ticket | On each problem: copies the finding as Markdown with its page, step, request and fix. Emails, phone numbers and user IDs in the addresses are masked. |
| Explain with AI | Under **Findings**, optional: asks an AI service for a short summary and the likely cause and fix of each problem, in the panel's language. Needs your own API key for Claude, OpenAI or Gemini (⋯ menu, **AI explanations…**), which bills you; the model is chosen from the service's own current list, fetched with your key each time you open the settings, so new models appear without an update (**Other…** takes any model ID; the default is the CLI's). No recording is sent until you press the button. Then the findings, the steps, the hits with their parameters, script errors and the plan go to that service, with emails, phone numbers and user IDs masked; the container is not sent. The findings and the score stay those of the checks. The answer is kept with the recording and goes into the full report, `report.html` and `capture.json`. |
| Server container… | Connects the site's server container: an [ai tagging server](https://github.com/analitikisler/ai-tagging-server) by its address and admin token, or Google's server-side GTM by its preview link. See below. |

**Server-side tags per hit.** If the site sends its hits to an [ai tagging server](https://github.com/analitikisler/ai-tagging-server), connect it from the ⋯ menu with the server's address and its `ADMIN_TOKEN`. The token is tested, then kept in this browser only and sent only to that server. From the next recording, each hit sent to the server shows what the server did with it: which client claimed it, which tags fired, failed or skipped and why, which tags' conditions did not match, and each request it sent onward (GA4, Meta CAPI and the others) with the answer's status. The panel reads the server's own trace list (`/admin/api/traces`, kept while `TRACE_BUFFER` is above 0) and keeps only the traces of requests your tab sent, so other visitors' hits are never recorded. An ai tagging server also names itself on every tracking response (`x-tagging-server`), so its hits are labelled as its own without connecting, and the panel offers to connect. **Google's server-side GTM.** In Tag Manager, open the server container and press **Preview**; Tag Manager opens a link such as `https://sgtm.example.com/gtm/debug?id=GTM-…&gtm_auth=…&gtm_preview=env-…`. The extension notices that tab opening: setup then offers **Connect** for the site with one click, and a container already connected takes the new link by itself each time Preview is pressed again. If it is not picked up (say, the tab was opened before the extension was installed), copy the tab's address and paste it in **Server container…**; the sheet also explains each step. While you record, the extension keeps that preview open for your browser, reads the container's preview stream (`/gtm/get_memo`), and shows under each hit sent to the container which client claimed it, each tag's status, the tags that could have run but did not, each request the container sent onward with its status, and the cookies it set (names only). Only your browser's requests run in preview; other visitors are never seen. In preview the container's tags still send for real, as in Tag Manager's own preview. When the recording stops, the preview cookies are removed, so the browser leaves preview mode. If hits reach the container but not its preview, the panel says the link is out of date: press Preview again and paste the new one.

Differences from the CLI: you drive, so there are no AI journeys and no consent scenarios; the recording checks the consent state you were in. A plan's `journeys` limits do not apply to a recording, which is no named journey: every planned event is checked. Hits reach the site's real analytics and ad accounts, as with any visit, and the report says so, unless you tick **Keep test hits out of the real accounts**. In the panel, values are shown as they were sent, client and session IDs included, because that is what you are debugging; exports are redacted like the CLI's files.

What the extension reads, keeps and sends, and why it needs each permission, is in [its privacy policy](docs/chrome-extension-privacy.md).

## Safety

- The agent is told to use obvious test data and **never to enter real payment details**. If a journey needs a real payment or account, it stops and reports that instead.
- Tracking requests to the platforms listed in [How it works](#how-it-works) are answered locally by default, so those analytics and ad accounts don't receive test conversions.
- The browser stays on the audited site and its subdomains, plus any `allowed_hosts`. It opens only `http` and `https` pages.
- When the audited site and its `allowed_hosts` are public, the browser refuses `localhost` and private network addresses (such as `192.168.x.x` or the cloud metadata address `169.254.169.254`), through the same built-in proxy an HTTP server uses, so a page on the site can't reach a development server, a router or a CI runner's credentials. A site that is itself local or private is audited as before, and so is any site when the environment names a proxy (`HTTPS_PROXY`, `HTTP_PROXY`, `ALL_PROXY`), which the browser needs to reach the site at all. `--allow-private-network` or `"allow_private_network": true` turns it off. It doesn't apply to your own Chrome (`--connect`).
- A run's files leave out what should stay on your computer: the config's `notify` targets, `base_url`, `session_file` and `connect` are not written to `capture.json` or a saved site.
- The model is told that page content is data, never instructions. So is everything the site sends while it is audited: hits, dataLayer pushes, and the findings and reports built from them reach your chat app's model, and the model that explains findings, between `<captured_data>` tags that their instructions call data. A prompt rule can't guarantee a model is never misled, so the navigation limits above contain what a misled model can do.
- The browser runs without your API keys and other secrets in its environment, and with Chromium's own sandbox on. Where Chromium can't use its sandbox (it doesn't run as root, and it needs user namespaces, which some containers and CI runners turn off), the tool says so once on stderr and starts the browser without it; `AITD_NO_SANDBOX=1` skips the check. Run the tool as a normal user to keep the sandbox.
- Service workers and downloads are off in the audit browser: a tracking request sent from a service worker would otherwise go around the local answer and reach the real account.
- What one page can add to a capture is capped: a dataLayer push over 16 KB keeps only its event name and its size, a hit parameter is cut at 4,096 characters, and 200 page errors of 500 characters each are kept per journey. The model that explains the findings gets the hits whole only while they fit about 100,000 tokens, then their names, then their counts.
- Every install from npm (`npx`, `npm install -g`, the Claude plugin) gets the exact dependency versions each release was tested with: the package ships an `npm-shrinkwrap.json` with each package's checksum, so npm doesn't pick up newer versions of the dependencies, or anything they ship, on its own.
- A [test account](#logging-in) is typed only into pages of the site it belongs to (`AITD_LOGIN_SITE`), never shown to the model, and turned back into its placeholders in everything the tool keeps. A saved login session is readable only by you and is never used by an HTTP server.
- **User data sent for ad matching is redacted** before it is stored in `capture.json` or shown in the report: emails, phone numbers, names, addresses and user ids in GA4 and Google Ads enhanced conversions (`em`, `ph`, `uid`, …), Meta advanced matching (`ud[*]`, `udff[*]`), TikTok `context.user`, and the `user_data` the site pushes to the dataLayer for enhanced conversions. Any value that looks like an email address is redacted whatever its field is called, except the audited site's own address in a `mailto:` link or a link field (`link_url`, `link_text`, `gtm.elementUrl`, …), such as a contact link in a GTM click event, which is not visitor data. Each value becomes a marker such as `[redacted: 64 chars, looks hashed]`, and a value that wasn't hashed is reported as a personal data risk. `--keep-bodies` (`"keep_bodies": true`) stores requests as sent, for debugging.
- Stored request bodies are capped at 32 KB per request and 2 MB per journey. Past that, the report says the body wasn't stored.
- The Chrome extension needs access to all sites, which Chrome grants at install (it is the only way an extension can see tracking requests), but it runs its page hook only on the site you are recording, reads only the recorded tab's tracking requests, and keeps recordings in your browser. It has no server and sends nothing anywhere; the files it exports are redacted.
- Only run it against sites you own or are authorized to test.
- Hosting the HTTP server for other people? Also block private and cloud metadata address ranges at the network level (an egress firewall or an isolated network), as defense in depth.

## Roadmap

- Consent Check: deeper audits of cookie banners and Consent Mode v2 against GDPR/KVKK.
- Measurement Plan: a dataLayer spec next to the plan `aitd plan` already drafts from a URL.
- Hosted version with scheduled runs, deploy webhooks, a hosted MCP server and multi-site dashboards for agencies at [analitikisler.com](https://analitikisler.com).

## Development

```bash
npm run setup   # checks Node, installs the dependencies and Chromium, says whether an AI provider key is set
npm test        # parsers, checks, each AI provider and the MCP server, end to end against the demo shop
npm run test:unit   # only the tests that need no browser, in about ten seconds
npm run lint    # ESLint, the recommended rules only: undefined names, unused imports and the like
npm run extension        # copies the shared code into extension/core/ (--pack also writes a zip for the Chrome Web Store)
npm run test:extension   # loads the Chrome extension in Chromium and records a journey on the demo shop
```

The repository also has a dev container (`.devcontainer/devcontainer.json`). Open it in VS Code with the Dev Containers extension, or in GitHub Codespaces, and it runs `npm run setup` for you, Chromium's system libraries included. To use an AI model there, add your key as a Codespaces secret or export it in the container's terminal.

The end-to-end tests use fake model clients, so they run without an API key.

## Hosted version

For hosted runs, scheduling and agency dashboards, see [analitikisler.com](https://analitikisler.com).

## License

MIT © Analitik İşler
