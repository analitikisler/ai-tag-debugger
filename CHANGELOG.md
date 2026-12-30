# Changelog

## Unreleased

Fixes from a full review of the project. Three changes can alter results you already rely on: an unfinished journey now exits with 1, ad pixels of every platform are checked for consent, and more cookies count as tracking cookies. A baseline or a CI gate may need a look after the update.

- The Chrome extension says why a request failed. One stopped by your own ad blocker is no longer a broken finding about the site: it is marked "blocked", and one `hit_blocked` (info) line names the platforms. Other failures name the browser's error. An answer the browser only kept from the page no longer counts as a failure.
- New check `hit_csp_blocked` (broken), in the CLI and the extension: the site's own Content-Security-Policy refused a tag's request. Such a tag used to look as if it had never fired. The finding names the directive and the host to add.
- New purchase checks that need no plan: `purchase_currency_missing` (broken), `purchase_id_missing`, `purchase_total_mismatch` and `purchase_repeated` (warnings; a repeat is info on GA4, which drops it). A site that passed before can get new findings and a lower score; `--update-baseline` accepts them.
- New GA4 checks (warnings): `ga4_event_name` for a name that breaks Google's rules or uses a reserved prefix, and `ga4_limits` for parameters, values, items and user properties past what GA4 keeps.
- New check `push_not_sent`, in the CLI and the extension: a GA4 hit without the value, currency, order ID or items its dataLayer push carried (warning), or with a different value (info).
- New platforms: Reddit, Taboola, Outbrain, Amazon Ads and Yandex Metrica events are read and checked, and their requests are answered locally during an audit instead of reaching the real accounts. A site that uses them can get new findings, such as an ad hit sent before consent.
- Chrome extension: load a Tag Manager container export, and each dataLayer push lists the tags it should have fired and which condition stopped the others; findings and the report name the tag behind an event.
- Chrome extension: compare a recording with an earlier one to see events and parameters that are no longer sent and problems that are new or gone.
- Chrome extension: new checks `spa_page_view_missing` and `spa_page_view_stale` (warnings) for single-page-app routes that send no GA4 page_view, or one that still names the page before.
- Chrome extension: test mode ("Keep test hits out of the real accounts") answers the recorded tab's tracking requests in the browser, so a test order never reaches GA4 or the ad platforms. It needs a new permission, `declarativeNetRequestWithHostAccess`.
- Chrome extension: Grant all and Deny all buttons send Google's tags a consent update while recording, and each problem can be copied as a ticket.
- New check `user_data_empty` (warning), in the CLI and the extension: customer data that is a word such as "undefined", or the hash of one or of an empty field. The bare word is no longer reported as personal data in plain text.
- Chrome extension: reads the published Tag Manager container from the site, with no export, and names its tags by what they do. It downloads the script the page itself loads, only when you ask, and never runs it.
- Chrome extension: test mode can let GA4's own hits through, to watch them in DebugView while the ad platforms get nothing.
- New platforms: Segment, Amplitude and Mixpanel events are read and checked, and their requests are answered locally during an audit instead of reaching the real accounts. An email address in their customer profiles is not reported as personal data in plain text, since holding it is what they are for.
- New checks, in the CLI and the extension: `client_id_mismatch` (a GA4 hit with another client ID than the `_ga` cookie), `cross_domain_split` (one GA4 property gives the visitor a new client ID on a second domain) and `user_data_hash` (customer data hashed with MD5 or SHA-1 instead of SHA-256), all warnings, and `user_data_missing` (info: conversions sent to Google Ads, Meta or TikTok with no customer data).
- Chrome extension: send a test dataLayer push while recording, or edit and resend one the site made. `client_id_changed` now works in recordings too.
- New platform name: Insider. Its requests are shown, but not read as events, since their format is not published.
- New checks `tcf_mismatch` and `tcf_vendor_refused` (risks), in the CLI and the extension: on a banner with IAB TCF, Google hits that claim ad storage the visitor refused, and hits to an ad platform the visitor refused by name. A site that passed before can get new findings. The Consent section and tab show what the visitor allowed.
- Chrome extension: block the platforms you did not select, browse with Global Privacy Control on (new check `gpc_ad_hits`, info), and export the tracking requests as a HAR file.
- Chrome extension: open a HAR file from another browser, a phone or a colleague and check it like a recording; show GA4 hits in DebugView without changing the site; and export the timeline as CSV.
- Chrome extension: **Explain with AI**, off until you add your own API key for Claude, OpenAI or Gemini: a summary and the likely cause and fix of each problem, in Findings and the report. Pick the model from the service's own current list, so new ones appear without an update. No recording is sent before you press the button, and personal data is masked first. The checks still decide the findings and the score.
- New command `aitd models` and MCP tool `list_models`: the AI models your key can use right now, straight from the provider. On a local MCP server, `make_plan` and `run_audit` take a `model` and an `ai_provider`, and `aitd mcp` takes `--provider` and `--model`.
- Fixed: `--provider` with a config that names another provider asked it for the config's model.
- Fixed: with only some platforms chosen, the AI summary could call another platform's planned events missing although it had sent them. The model now gets only the chosen platforms' part of the plan, and is told which others sent data.
- Fixed: a finding about a Google Ads conversion said no tag in the container export sends it. Conversion tags are now matched by their label, and a trigger that lists several events (`^(add_to_cart|purchase)$`) counts for each of them.
- Fixed: the extension listed the planned events a recording did not reach without their names.
- Fixed: the extension's full report checked every platform on the page, not only the ones chosen in setup.
- The HTML report and `plan.html` have a new look, Çini · Mercan, the Analitik İşler design system: warm grounds in light and dark, the Gabarito and Azeret Mono fonts carried in the file, plain platform chips so the severity colours stand out, and a patterned band above the footer (left out of white-labelled reports). The layout is the same. Each file is about 150 KB larger because of the fonts. The Chrome extension's report follows.
- Fixed: a Meta event sent by POST, which the pixel does once the address passes 2048 characters (a purchase with many items, for example), read as "(unnamed)" with no parameters, so a planned Purchase was reported as missing. Its name, value, order ID, event ID and user data are now read from the form body. Pinterest events sent in a POST body are read the same way.
- Fixed: user data in a multipart POST body, and in Pinterest's `pd` parameter, was not redacted in saved captures and exports.
- MCP over HTTP: a request with a malformed address no longer stops the server. `finish_audit` keeps the audit open until the report is written, so a reports folder that cannot be written no longer costs the run.
- The example workflows use the current `actions/cache` and `actions/upload-artifact`.
- MCP: an inline `measurement_plan` is checked like a saved one before the browser closes, so a plan the checks cannot read no longer costs the run. Tool calls on one audit run one after another, so two sent together no longer share a step. `consent_matrix` says when the page would not open instead of "no consent banner", and answers wholly in the language asked for. The stdio server exits when the app that started it goes away, even with an audit open. `aitd mcp --data-dir <dir>` is now honoured: it was accepted and ignored.
- Capture: a GA4 batch joined with CRLF, as gtag.js sends it, no longer leaves a carriage return in event names and values (which raised a false invalid-currency finding on purchases). A malformed `/b/ss/` path can no longer throw inside the request handler. Clarity's and Hotjar's own scripts load again while hits are answered locally. Two events of one name in a batch each show their own parameters, in the report and in `get_hit`. GA4 custom item parameters past the ninth decode correctly.
- Redaction: the page address stored with each hit and dataLayer push is redacted like every other address. User data inside any JSON parameter is redacted, not only in Pinterest's `pd`. The test account's password is also scrubbed when a form or JSON encodes it.
- Navigation limits: a tab the page opens (`target=_blank`, `window.open`) is held to the audited site like the page itself. `localhost.` with a trailing dot counts as localhost.
- Checks: events that share an event ID are no longer listed as matching the plan next to the warning about them. A GTM container that runs inside a same-site iframe is no longer reported as never having run. The journey funnel counts `session_start` and `first_visit` carried as flags, as the checks do.
- Consent scenarios detect other platforms the way journeys do, no longer click "Accept necessary only" or "Kabul etmiyorum" as accept, and log a start page that fails to open.
- Cookies set under one name on two paths are followed separately, which ends a "changed" cookie reported at every later step.
- A saved site replays with platform detection as it was when saved, so `aitd replay` no longer reports findings as missing. `detect_providers` in a config is read (new README row).
- CLI: `aitd login` stops when the site does not open instead of saving an empty session. `aitd plan import --no-branding` leaves the branding out. A sentence that means "check against the plan" asks for the site. A third plan or run saved within one second gets a folder of its own. `--against` with `--journey checkout` keeps the events planned for `purchase`. `plan export` keeps a trigger given as text and a user property given as a name. An SMTP server that hangs up can no longer leave a run waiting. `report.pdf` is written when a folder name holds `#`, `?` or `%`. A plan named with `--against` prints its warnings once. The help and the "no key" line name the same variables that turn AI on.
- Reports: plan change lines are translated in Turkish reports. The CSV names events pushed with `gtag()` and quotes values holding a carriage return. An added event in the Markdown plan changes no longer nests as a list. Printing from the browser shows the fix steps and places again. A finding marks only its own step when two steps share a label. English counts of one read "1 run" and "1 planned event"; two Turkish consent cells are translated.
- The egress proxy ends a response whose upstream died mid-body, a failed job pool stops starting jobs, and each recording limit is reported for its own log.
- Exit code: a journey that did not finish now gives exit code 1 (unless `--fail-on never`), as `junit.xml` and the verdict already said. Before, such a run exited 0 under the default `--fail-on broken`.
- Consent checks cover every ad platform: Pinterest, Snapchat, X, LinkedIn, Microsoft Ads and Criteo hits sent before consent or after a reject are findings like Meta's and TikTok's, and the "analytics only" column treats them as ad tags. The cookies the tag inventory already attributed to ad vendors (`_gac_*`, `MUID`, `_uetmsclkid`, `_cto_*`, `__kla_id`, `_pinterest_*`, `sc_at`, `bcookie`, `lidc`, `ttclid`) now count for the cookie checks. TikTok's `CompletePayment` is checked as a purchase.
- GTM export: a tag is judged on every push its trigger fired on, so one that needs consent is no longer reported as not fired when consent came before the next page. The built-in Initialization and Consent Initialization triggers are known, and a Data Layer Variable's default value is used.
- report.md: text captured from the page or written by the model can no longer break a table, start a heading or become a link. An explanation always lands on the finding it was written for, also when accepted findings come first. The Plan vs. site table stops at 20 rows, a cookieless ping under "No choice, next page" reads as one, and "analytics-only consent" says "not checked" when that scenario did not run.
- The consent metric counts tags that send on the next page without a choice, and a default the Google tag reports as set late.
- A model request the step stopped waiting for is cancelled, so the process no longer stays alive for minutes after the report. An OpenAI-compatible provider falls back to plain JSON only when it cannot take a schema, not on a wrong key or a rate limit.
- CLI: `aitd replay a b --out dir` writes each site's report to its own folder under `dir`, and replay prints where the report is. `--save-steps` stores a journey's start as a path without the test campaign parameters, so the config also runs against another host. A sentence keeps the address as written (`http://`, port and path) and no longer takes "node.js" for a site. Plan sheets carry `aliases` and `allow_multiple`, and an import keeps `consent_mode: false` from the site's latest plan. A config that carries its own plan is no longer offered a learned one.
- An image file name such as `logo@2x.png` is no longer reported as an email address in a hit.
- Over HTTP the MCP server no longer refuses public sites whose address starts with 192.0 (WordPress.com's among them) as private: only the two reserved blocks, 192.0.0.x and 192.0.2.x, are refused, and the documentation ranges 198.51.100.x and 203.0.113.x now are too.
- Docs say what the HTTP server serves (the report files in its reports folder, earlier audits' included), and no longer promise that `--providers` and `run --out` will be removed: both keep working.
- `plan.html` is written in the report language: `aitd plan --lang tr` (and `plan import`, and the plan a first run learns) gives a Turkish page. It was English only.
- A hit's parameter tips are never another vendor's: a Pinterest hit no longer explains `tid`, or a Snapchat hit `v`, with GA4's meaning.
- A duplicate is counted once and shown the same everywhere: the Summary and the Findings card use the check's own number and both say "per action".
- Redaction: a JSON body cut at the 32 KB limit now loses email addresses inside arrays and everything under `user_data`, as a whole body does. A GA4 event parameter named `country`, `city`, `region` or `zip` is still redacted but no longer reported as user data sent in plain text.
- report.md no longer says "no plain-text email or user data in any hit" when an `--events` filter left the finding out.
- Turkish: the report shows the language as "Türkçe", and "temel dosya", "banner" and "Görünüm" are used the same way throughout.
- Speed: a report for a long run (5,000 hits) renders in less than half the time, and an audit reads the site's runs folder once instead of once per journey.
- A run in another language prints in that language: with `--lang tr` the progress lines, the note a journey ends with (which the reports show), the lines after the run and the offer to save a learned plan are Turkish. They were English whatever the language.
- The verdict headline names a problem that has no event of its own in plain words ("the Consent Mode default carries a consent or data risk") instead of the check's internal name, in both languages.
- Steps saved from one address of a site replay on the address being audited now: a config written by `--save-steps` keeps page loads as paths, and steps reused from an earlier run follow the site to another port, `www` or `https`.
- A button inside a consent banner drawn in a shadow root (Usercentrics, Efilli) is no longer refused as "covered by" its own banner when something small overlaps it.
- A page stuck in a script costs each step one two-second wait instead of four in a row.
- The report writes each parameter tip once; hovering the "?" shows the same text screen readers get.
- Docs: README rows for `--topic`, `--yes` and `detect_providers`, the commands each option applies to, the `decline_cookies` journey, the four tabs of a step, and `--host` and `--reports` for the MCP server; the project layout in CONTRIBUTING lists every module.

## 0.23.1 (2026-12-16)

- Fixed in the Chrome extension: a measurement plan whose events are limited to named journeys (`journeys`, as plans drafted for the CLI are) was mostly left unchecked on a recording. An event the recording sent counted as not checked, so the sample plan showed "1 of 11 seen" after a full checkout. A hand recording is no named journey, so the limit no longer applies there: every planned event the recording sent counts and is checked for its required parameters, and one it did not send reads as not reached.
- Fixed: a run that passed with planned events it never reached, as a hand recording in the Chrome extension can, said "all 7 planned events fired correctly" in the verdict. It now counts the ones that fired: "5 of 7 planned events fired correctly".
- The Chrome extension has a privacy policy (`docs/chrome-extension-privacy.md`, in English and Turkish): what it reads, keeps and sends, and why it needs each permission. README links it.

## 0.23.0 (2026-12-16)

- Runs can report different findings than 0.22.9 on the same site: the new `client_id_persisted` and `hit_failed` findings appear, and duplicates, `container_duplicate`, `before_consent` and the unhashed personal data check are counted differently (see below). A baseline written with 0.22.9 can then list new or stale entries; `--update-baseline` rewrites it.
- Fixed in the extension: Tag Manager's preview cookies (`gtm_auth`, `gtm_debug`, `gtm_preview`) were listed among the cookies the site set before consent. In a batched request, each event's server-side GTM card now lists only the GA4 send that carried that event.
- The extension picks up a server-side GTM preview link by itself: when Preview is pressed in a server container, Tag Manager opens a tab on the server's /gtm/debug address, and setup offers to connect it with one click. A container already connected takes each new preview link automatically. Setup has a Server container section, the connection sheet explains both ways to connect (picked up, or pasted), the Where hits go card points an unconnected server-side GTM to its preview, and the first-run tour mentions it.
- The Chrome extension reads Google's server-side GTM preview. Paste the link Tag Manager opens on Preview in the server container (⋯ → Server container…), and each hit sent to the container shows which client claimed it, each tag's status, the tags that did not fire, what the container sent onward with its status, and the cookies it set. Only the recording browser's requests are in preview, and it leaves preview mode when the recording stops.
- Fixed: a container served from the site's own domain read as loaded twice (`container_duplicate`), because Google's own script fetches a `gtg_health=1` copy from googletagmanager.com to check that first-party serving works. That probe is no longer counted as a container load.
- Fixed in the extension: a tracking request the browser cancelled as the page was left (`net::ERR_ABORTED`) was reported as a delivery failure (`hit_failed`). It is now marked as aborted, which is no failure.
- Fixed: a recording that starts with a reload could take in the previous page's goodbye hit (gtag's `user_engagement` on leaving), because Chrome can send it after the new page has started. Before the reload, the page being left now names each request it sends, and those requests are left out; they still reach the site's accounts unchanged.
- The CLI and the extension recognise an ai tagging server by the `x-tagging-server` header it sends on tracking responses. Its hits carry the ai tagging server badge with no setup, the extension offers to connect it for per-hit traces, and the report's server-side finding names it. Where a site uses another server container (server-side GTM, Stape, Elevar), the extension's "Where hits go" card mentions the ai tagging server as an open-source alternative.
- The Chrome extension connects to an ai tagging server (⋯ menu → Server container…, with its address and admin token). Each hit sent to it then shows which client claimed it, which tags fired, failed or skipped and why, and what the server sent onward to GA4, Meta and the others. Only the traces of the recorded tab's own requests are kept.
- Fixed: one event sent several times with different contents (three `view_promotion` hits for three banners) was reported as a duplicate. Only hits that say the same thing count now; timing fields are left out of the comparison.
- The extension's Consent tab reads the Google tag's own consent state when the dataLayer has no consent command, as when a consent platform's GTM template (efilli, Cookiebot, OneTrust) sets it. It no longer says "No Google consent mode found" on those sites.
- The Consent tab says what a GA4 or Google Ads verdict rests on: cookieless pings, no `_ga` / `_gcl_*` cookie written, and a new client ID on each page load (or that one page load can't show it yet). A `_ga`, `FPID` or `_gcl_*` cookie written while its signal was denied is now reported as a problem. The report's consent line for GA4 reflects `client_id_persisted`.
- New check `client_id_persisted` (risk): GA4 sent the same client ID (`cid`) on more than one page load while its hits said `analytics_storage` was denied. Cookieless pings get a new ID on every page load, so this one was stored before consent. The extension's Consent tab shows it under GA4.
- Fixed in the extension's side panel: search lost focus after each keystroke, the ⋯ menu and the "Not selected" list could not be clicked, the "All" filter could not be turned off, and a second recording in the same tab could miss its first events.
- Fixed: the same event sent to two Meta pixels (or two GA4 properties) read as a duplicate, and as GA4 and Meta disagreeing on how often it was sent. Duplicates and the cross-platform comparison now count per tracking ID; the comparison notes when a platform sent to several IDs, and the extension's event rows show which pixel or property each hit went to.
- The extension names each step after the page's title ("Lina Yemek Masası") instead of "Route /…", and a route change that only changes the query or the hash (a filter, a tab) no longer opens a new step.
- Fixed: in the report's Consent section, the Google tag's own consent state sat flush against the commands above it, and the Turkish "Güncelleme" label ran into the step next to it.
- Fixed: the Chrome extension declared site access as optional, so Chrome refused its request listeners ("You need to request host permissions in the manifest file…") and tracking requests could go unrecorded. Site access is now part of the install, as `webRequest` requires.
- `before_consent` now compares times within the step the visitor accepted in, so a pixel that fired on page load, before the banner was answered on the same page, is reported.
- Fixed: GA4's user ID (`uid`, `user_id`) was reported as unhashed personal data. It is the site's own pseudonymous ID, sent as it is by design; it is still masked, and is flagged only when its value is an email address or a phone number.
- New check `hit_failed` (broken) on live runs: tracking requests that failed or got an HTTP error, so those events never reached the platform.
- Fixed: a consent platform's auto-blocking (such as efilli's on a Next.js site) made one Google container read as loaded several times, so runs reported a false `container_duplicate`. A container script now counts as loaded only once it is added to the page as a script that runs. The duplicate warning names each source once, with how many times it loaded.
- Fixed: the Google tag's consent and conversion pings to `pagead2.googlesyndication.com` were labelled Google AdSense; they are Google Ads, as on Google's other hosts.
- The report's consent card judges the Consent Mode default by the four signals that decide what tags may do, so a default with only `security_storage` granted reads "denied" instead of "mixed" (now "partly granted" when those signals really differ), and a platform with no consent problems reads "Respects consent" instead of "OK".
- Chrome extension preview, **ai tag debugger** (`extension/`): record a site's tracking while you browse it yourself in Chrome, then run the CLI's checks on it and open the same HTML report, in English or Turkish, from Chrome's side panel. Hits show live, grouped by step, with their parameters and HTTP status; dataLayer pushes are recorded from the first one, with or without a GTM container; a measurement plan can be chosen per site; and the run exports as a redacted `capture.json` and `report.html`. Not in the Chrome Web Store yet: `npm run extension`, then load `extension/` unpacked (README: Chrome extension).
- The extension's side panel is redesigned as **ai tag debugger**: a first-run tour; a setup that asks which platforms are being tested (with the ones found on the page marked), the plan and the start options; Stop and Start over in the header; Events with platform filter chips, readable labelled parameters (Readable, All parameters with an explanation for every key, Raw), user properties, every item field with Compare, the consent each hit was sent under, and server-side routes (sGTM, Google tag gateway, Stape, Elevar, hits that bypass the server container) with a "Where hits go" card; a dataLayer tab that links pushes to the hits they fired; a Consent tab that keeps what the visitor chose apart from whether tags obeyed; Findings with a score and "Show hit"; History; keyboard shortcuts and light and dark themes.
- The extension reads Google's container registry and the Google tag's consent state from the page, as the CLI does after each step, so it no longer reports a container that ran as never run.
- The extension shows values as they were sent, client and session IDs included, and redacts user data only in what leaves it (exports). The CLI and the MCP server still redact at capture.
- The HTML report no longer needs Node to render: its script hash, the brand colours and the consent tables moved into modules the extension shares (`src/sha256.js`, `src/brand-css.js`, `src/consent-table.js`), and the version is read from `src/version.js`. Reports are unchanged.

## 0.22.9 (2026-12-16)

Security fixes from a review of the tool. Three of them change what you may have to set: `AITD_LOGIN_SITE` for a test account, `--allow-plan` for `make_plan` on an HTTP server, and `--allow-private-network` when a public site's pages must reach an address on your own network.

- A test account is now tied to its site. Set `AITD_LOGIN_SITE` (for example `https://www.yourshop.com`) next to `AITD_LOGIN_EMAIL` and `AITD_LOGIN_PASSWORD`: the account is used only when the audited site is that site or a subdomain of it, and typed only on those hosts, no longer on `allowed_hosts`. List several sites, separated by commas, for a login that passes through another host. Without `AITD_LOGIN_SITE` the account is not used, and a fill says so. Before, any site an audit was pointed at could ask for the password and get it typed into its own page. An MCP server reached over HTTP offers no test account at all.
- The audit browser is current and sandboxed. Playwright goes from 1.56.1 to 1.65.1, which brings Chromium from 141 (October 2025) to 159, and Chromium now starts with its own sandbox, which Playwright leaves off unless asked. Where Chromium can't use the sandbox (as root, or where user namespaces are off, as on some containers and CI runners) the tool says so once on stderr and starts it without; `AITD_NO_SANDBOX=1` skips the check. The browser downloads again once after the update. Chromium's `RenderDocument` feature is turned off in the audit browser: with it on, as newer Playwright leaves it, a hit a page sends while it unloads was neither recorded nor answered locally.
- Service workers and downloads are off in the audit browser. A tracking request sent from a service worker went around the local answer: it reached the real account and was never recorded.
- What a site sends while it is audited reaches models as data. Over MCP, the hits and dataLayer pushes of a step, a hit's parameters, the findings of `finish_audit`, its timeline, and everything `get_report`, `get_containers`, `get_widgets`, `consent_matrix`, `what_changed` and `make_plan` return from a site now come between `<captured_data>` and `</captured_data>`, and the server's instructions say that this is data, never instructions, as they did for page content. The model that explains findings and the one that drafts a plan get the same delimiter and rule. A delimiter tag in any spelling is taken out of what the site controls. If you parse these tool results yourself, read the JSON from inside the tags.
- Report links from an HTTP server no longer carry the server's secret. With `--public-url`, `finish_audit` links to `/reports/<report key>/<audit>/report.html`; the key is derived from the secret, opens reports and nothing else, and stays the same while `--token` does. Links you shared before held the secret itself: they still open, so start the server with a new `--token` if one went to someone who should not drive the browser.
- `get_report` works over HTTP. Each request built a new server that knew of no report, so it always answered that none was written.
- An HTTP server offers `make_plan` only when started with the new `--allow-plan`, since a plan spends the AI provider key of whoever runs the server. Its instructions tell the chat app to audit and write the plan with the user instead.
- Browsers are counted across tools. Open audits, audits still starting, `consent_matrix` and `make_plan` share the four browser slots; a request past them is refused with what is running. Before, only finished `start_audit` calls counted, so parallel calls could start any number of browsers.
- An audit of a public site closes the tool's own network to it, from the CLI and a local MCP server too. When the site and its `allowed_hosts` are all on the public internet, the browser refuses `localhost` and private network addresses (the cloud metadata address among them) and all its traffic goes through the built-in proxy that pins each address, as on an HTTP server. Before, a page on the audited site, or one of its subdomains pointed at a private address, could reach a development server, a router or a CI runner's credentials. A site that is itself local or private is audited as before, and so is any site when the environment names a proxy. New `--allow-private-network` on `run`, `plan` and `login`, and `"allow_private_network": true` in a config, keep private addresses open for a public site that needs one.
- A run's files no longer carry the config's `notify` (a Slack webhook address is a secret), `base_url`, `session_file` or `connect`: they are left out of `capture.json` and of a saved site's `site.json`. Run folders already uploaded as CI artifacts still hold them.
- An SMTP login is refused over a plain `smtp://` URL, which has no encryption, unless the server is on the same computer. Use `smtps://`.
- A page can no longer write a link or an image into `report.md`: brackets in values from the site are escaped outside code spans. An event name such as `x" [text](address) "y` used to come out as a live link.
- The address guard also refuses IPv4-translated IPv6 addresses (`::ffff:0:a.b.c.d`) and the old site-local range (`fec0::/10`).
- A site address whose host is only dots (`http://../`) is refused instead of naming a folder above the data folder.
- The plan page (`plan.html`) carries a content security policy, and a plan exported as CSV keeps a value that starts like a formula as text (a leading `'`, taken off again on import).
- The HTTP server's secret can come from the `AITD_MCP_TOKEN` environment variable, which keeps it out of the process list, and an audit's id is 16 characters instead of 8.
- Security updates for the packages ai-tag-debugger installs: `cross-spawn` 7.1.2 (command injection on Windows), `hono` 4.13.27 and `@hono/node-server` 2.1.13 (path and middleware bypasses in the HTTP MCP server's web framework) and `ws` 8.23.2. The development-only `minimatch` moves to 11.0.13, and the override now asks for at least 11.0.8. `npm audit` finds nothing.
- One page can no longer fill a capture or a model's context. A dataLayer push over 16 KB keeps its event name and its size, a hit parameter is cut at 4,096 characters, a hit keeps 300 parameters, addresses are cut at 16 KB, and 200 page errors of 500 characters each are kept per journey. A step result over MCP lists 200 hits and 100 pushes at most. The explain call sends the hits whole while they fit about 100,000 tokens, then their names, then their counts, and 20 page errors per journey.

## 0.22.8 (2026-11-04)

- Reproducible installs from npm: the package ships an `npm-shrinkwrap.json`, so `npx`, `npm install -g` and the Claude plugin install the exact dependency versions this release was tested with, each checked against its checksum, instead of resolving the version ranges afresh. A newer release of a dependency, or anything it ships, no longer reaches users until a release of ai-tag-debugger takes it. The shrinkwrap holds only the runtime packages (development tools such as ESLint are left out), and is written when the package is packed, from `package-lock.json`.

## 0.22.7 (2026-11-04)

- Audits can run in your own Google Chrome. Start Chrome with a debugging port and a profile folder for audits (README: Using your own Chrome), then add `--connect http://127.0.0.1:9222` to `aitd run` or `aitd plan`, or set `connect` in the config or on a local MCP server's `start_audit`. Each journey gets a fresh private window in that Chrome, as clean as the tool's own browser, which closes when the journey ends while Chrome keeps running. Capture, the answered tracking requests, the host limits and logins work as usual. Only a Chrome on the same computer is accepted, an HTTP MCP server never connects to one, and when no Chrome answers, the message gives the command that starts it.

## 0.22.6 (2026-11-04)

- Journeys can log in. Set a test account in `AITD_LOGIN_EMAIL` (or `AITD_LOGIN_USERNAME`) and `AITD_LOGIN_PASSWORD`: the model fills login forms with the placeholders `{{login.email}}`, `{{login.username}}` and `{{login.password}}`, and the browser types the real values, only into the audited site's pages, never into a frame from another site. The values are turned back into their placeholders in everything the tool keeps or shows (page views, steps, hits, dataLayer pushes, network calls, saved steps and reports), a password field's value is never read into the page view, and the browser doesn't get them in its environment. Over MCP, `start_audit` says whether a test account is set up.
- New ready-made journey `login` (or `signin`): logs in with the test account and expects GA4 `login`. A plan with a `login` event uses it with `--against`.
- New command `aitd login --site <url>`: log in by hand once in a browser window (a CAPTCHA, a phone code or single sign-on are fine) and the session is saved to `aitd/<domain>/session.json`, readable only by you. `aitd run --session saved` (or a file), the config's `session_file`, and `session: "saved"` on a local MCP server's `start_audit` start every journey logged in. An HTTP server never uses it.
- New check `user_id_missing` (info): after logging in with the test account, GA4 hits went out without the site's user ID (`uid`), so GA4 can't tie the visit to the account. A baseline written with 0.22.5 can then list new entries; `--update-baseline` rewrites it.
- ai-tag-debugger is a Claude plugin: `/plugin install ai-tag-debugger --marketplace analitikisler/ai-tag-debugger` in Claude Code adds the MCP server and an `audit-tracking` skill that walks Claude through an audit: what to ask first, which tool answers which question, how to walk the journey and how to explain the findings. The plugin lives in `plugin/`, pins the npm version it starts, and is ready for Anthropic's plugin directory. Its README lists everything it runs, fetches and writes.

## 0.22.5 (2026-11-04)

- Runs can report findings 0.22.4 did not on the same site (`container_not_run`, `container_held`). A baseline written with 0.22.4 can then list new entries; `--update-baseline` rewrites it.
- After every step the tool reads Google's own registry of the containers that ran (`google_tag_manager`), so the Google containers card, `report.md` and MCP say when a container never ran, however its script got into the page.
- New check `container_not_run` (warning): a GTM container was downloaded or asked for but never ran on any page of the run, so none of its tags fired. When a consent platform held it back and the run never consented, `container_held` (info) says so instead.
- Fixed: a container the page only preloaded (`<link rel="preload">`, as Next.js does before its own code adds the script) or that ran without the tool seeing it added (as when a consent platform's auto-blocking replaces the browser's own functions) was missing from the containers card. It now has a row saying which.
- Found on a live Next.js site: GTM was only preloaded and never ran, because the site's own scripts were served as HTML and its app crashed on start. `page_crashed` reported the crash; the containers card now also shows that GTM never ran.

## 0.22.4 (2026-11-04)

- Runs can report a finding 0.22.3 did not on the same site (`iframe_message_unhandled`). A baseline written with 0.22.3 can then list new entries; `--update-baseline` rewrites it.
- New **Messages from iframes** card under the inventory and a table in `report.md`: each event an iframe posted to the page with `postMessage` (a form or checkout saying it is done), and what the page did next: pushed or sent the same event, did something else within 3 seconds (perhaps the same event under another name), or nothing. Only the message's name and field names are recorded, never values. Housekeeping messages (resizing, ready and heartbeat pings) are left out. `capture.json` keeps them under `frameMessages`.
- New check `iframe_message_unhandled` (info): an iframe posted an event to the page, but the page pushed nothing to its dataLayer and sent no hit right after, so a conversion completed in the iframe can go untracked.
- MCP: step results list the messages iframes posted at that step, `finish_audit` and `run_audit` end with them and what the page did, the JSON timeline lists them per step under `iframe_messages`, and `get_report` returns them with `part: "messages"`.
- New guide, [Google containers, embedded widgets and iframes](docs/guides/containers-and-widgets.md), in English and Turkish: what the containers, widgets and messages cards show, what each of their findings usually means and how to fix it, with a page listener that relays an iframe's event to the dataLayer.

## 0.22.3 (2026-11-04)

- Runs can report a finding 0.22.2 did not on the same site (`widget_events_unshared`). A baseline written with 0.22.2 can then list new entries; `--update-baseline` rewrites it.
- New **Embedded widgets** card under the inventory and a table in `report.md`: per third-party widget (a booking, chat or payment widget, a video), the pages it was embedded in, the containers it loaded, the tracking it sent to its own accounts and to the site's, the events and consent commands in its own dataLayer, and the events it pushed that never reached the site's accounts.
- New check `widget_events_unshared` (info): a widget pushed events to its own dataLayer, such as a completed booking, that none of its hits to the site's accounts carried. The page's tags can't read a widget's dataLayer, so those conversions can be missing from the site's analytics and ad accounts.
- MCP: the new `get_widgets` tool lists the embedded widgets an open audit's pages had so far. `finish_audit` and `run_audit` end with them, `get_report` returns them with `part: "widgets"`, and the JSON timeline lists a widget's dataLayer events per step under `widget_pushes`.

## 0.22.2 (2026-11-04)

- Runs can report a finding 0.22.1 did not on the same site (`container_failed`). A baseline written with 0.22.1 can then list new entries; `--update-baseline` rewrites it.
- Each Google container shows its published version (the number its `gtm.js` or `gtag/js` data opens with, as in GTM's Versions tab), the script's size and how long it took to load, in the Google containers card, `report.md` (a new **Version and size** column) and over MCP: step results, `get_containers`, `finish_audit`, `run_audit`, the JSON timeline and `get_report` with `part: "containers"` (`version`, `size_bytes`, `transfer_bytes`, `load_ms`). `capture.json` keeps each container script's answer under `containerScripts`.
- New check `container_failed` (warning): a container script that failed to load or was answered with an error status, such as a wrong container ID or a server container that doesn't serve `gtm.js`, so none of its tags ran on that page.

## 0.22.1 (2026-11-04)

- Runs can report different findings than 0.22.0 on the same site: an embedded widget's own hits no longer count as the site's, so a planned event only a widget sent is now missing, and the new `widget_tracking` and `iframe_container` (info) findings appear. A baseline written with 0.22.0 can then list stale or new entries; `--update-baseline` rewrites it.
- Fixed: hits sent from inside an iframe counted as the site's own tracking, so an embedded widget (a booking or chat widget, a payment form, a video) tracking to its vendor's own accounts could satisfy a planned event, be listed as the site's unplanned events, or move the scores. Hits, dataLayer pushes, vendor calls and container loads from an iframe now record its origin, the page it is embedded in and whether it is on the site's own site. A third-party iframe's hits to accounts the site's own tags don't use are the widget's: they are left out of plan matching, coverage, duplicates, unplanned events and the scores, and kept for the consent and personal data checks, whose findings name the widget. A plan drafted with `aitd plan` leaves them out too.
- New `widget_tracking` (info) finding: each embedded widget that tracked on its own, with its accounts and events. New `iframe_container` (info) finding: a container in a same-site iframe beside one in the page, which the page's dataLayer pushes and consent never reach.
- The Google containers card and `report.md` table say which containers ran in an iframe. MCP step results mark each hit from an iframe and whether the plan checks count it, and the JSON timeline lists widget hits per step under `widget_hits`.

## 0.22.0 (2026-11-04)

- Runs can report findings 0.21.0 did not on the same site (`container_duplicate`, `container_environment`, `datalayer_split`, `container_send_to_only`). A baseline written with 0.21.0 can then list new entries; `--update-baseline` rewrites it.
- New **Google containers** card in the Inventory section and a table in `report.md`: every GTM container and Google tag the pages loaded, with how it got there (a script tag in the HTML, the inline snippet, another script such as a consent platform, a Custom HTML tag or a Google tag in another container, a Zone or template, a `gtag('config')` command, an event's `send_to`, or a destination of the Google tag), the dataLayer it reads, whether it was served by Google or from the site's own domain, and the GTM environment when one is named. The source is read from the page as each script is added, not guessed from network requests. `capture.json` keeps them under `containerLoads`.
- MCP: the new `get_containers` tool lists the Google containers an open audit's pages loaded so far, with their sources. Step results and `get_step` list the containers each step loaded, `finish_audit` and `run_audit` end with them, the JSON timeline carries them per step, and `get_report` returns them with `part: "containers"`.
- Pushes to a dataLayer of another name that a container reads (`l=myDataLayer`) are recorded, marked with that name.
- New checks: `container_duplicate` (warning) for a container loaded more than once into one page, `container_environment` (warning) for a GTM environment loaded instead of Live, `datalayer_split` (info) for containers on one page reading different dataLayers, and `container_send_to_only` (info) for a destination only an event's `send_to` loaded.
- Development: the guide for coding agents is `AGENTS.md`, the name agents of any vendor read, instead of `CLAUDE.md`, and CONTRIBUTING.md points to it.
- Development: ESLint's `minimatch` is held at 11 through `overrides` in package.json, for the globparts denial-of-service advisory (GHSA-g3hv-75wg-m249) that no 3.x or 10.x release fixes; ESLint itself still ships an older one. The tool as installed from npm was never affected: `minimatch` is only a development dependency. `npm audit` reports none.

## 0.21.0 (2026-11-03)

- Runs can report findings 0.20.1 did not on the same site (hits with `ad_user_data` or `ad_personalization` granted before consent or after a reject, `gclid_not_stored`, `client_id_changed`, `consent_default_not_applied`, `page_blocked`, `page_crashed`, and tags sent with cookies when the visitor made no choice), and no longer reports `consent_default_missing` where a consent platform sets the default inside GTM. A baseline written with 0.20.1 can then list stale or new entries; `--update-baseline` rewrites it.
- OneTrust and Cookiebot in full. The Consent platform card gives their version, the consent model and region they applied to the visit (and says so when they counted it as consent without a choice), their groups or categories, whether their Consent Mode integration is on and which group or category grants each signal (OneTrust's from its own setting, Cookiebot's fixed), ads data redaction, auto-blocking, IAB TCF, and when the site last published its setup file.
- Fixed: Cookiebot's newer script exposes only `CookieConsent`, not `Cookiebot`, so the consent scenarios could not answer it and fell back to clicking. They now use either.
- Fixed: analytics only with OneTrust turned on group `C0002`, which sites that number their groups otherwise (onetrust.com uses `2`) do not have, so it did nothing there. It now turns on the group OneTrust's Consent Mode setting gives `analytics_storage`, and is skipped when ads share that group.
- The date of a consent platform's setup files fetched by script (OneTrust's, Cookiebot's), not only of its script tags, is recorded.
- CookieYes in full: the Consent platform card gives the law its banner follows, its categories, how it maps them to Consent Mode (the same on every site, read off its consent updates), how many providers it holds back and when its site script last changed. The consent scenarios answer it through its named buttons, which works in any banner language, and analytics only now works with it, through its preference center.
- Fixed: CookieYes's CDN (`cdn-cookieyes.com`) was not recognised as a consent platform host, so its calls were missing from the inventory and its script date from the report.
- MCP: `start_audit` takes `live: true` to let the tracking requests through to the site's real accounts, for checking them in GA4 Realtime or DebugView, Meta Events Manager or Tag Assistant. The start and `finish_audit` results begin with a LIVE line, and the report and `report.md` say the run was live (a CLI run with `block_hits: false` says so too). A local server allows it; an HTTP server only when started with the new `--allow-live` flag.
- A page that isn't the site is reported: a bot challenge shown in its place (Cloudflare, DataDome, HUMAN, Akamai) as `page_blocked`, and a page that crashed in the browser, such as a Next.js "Application error" after its own scripts came back as HTML, as `page_crashed`, both warnings. MCP step results warn on the step. Planned events not seen on such a run are unverified (info) rather than missing (broken).
- The consent scenarios open the start page like an ad click, with the same test campaign parameters as the journeys (none when `campaign_checks` is `false`), and gain a fifth column: no choice and on to the next page. A tag that sends with cookies there is flagged like after reject all, since browsing on is no consent under the GDPR or KVKK. The start page is opened once more for it.
- New **Consent matrix** under the consent scenarios, in the report and in `report.md`: per choice, from the page it leads to, the first Google hit and its consent, whether the campaign parameters reached it, whether the GA4 client id was kept, whether `_gcl_aw` holds the landing gclid, the cookies set, how long after the page started each tag was called, and the Google tag's own consent. Tracking cookies without consent, a client id that changes on accept and a UTM parameter lost from the first hit are marked.
- MCP: the new `consent_matrix` tool runs the consent scenarios on a site by itself, with `campaign` for the parameters to check, and returns the per-choice tag table and the matrix in about half a minute.
- MCP: `finish_audit` ends with a compact JSON timeline, one entry per step: the hits with their consent, consent commands, other tracking calls, the Google tag's consent when it changed, and the cookies and ids that changed. The new `get_report` tool reads a report this server wrote (`report.md`, `summary.json` or the timeline of every journey) by the name `finish_audit` or `run_audit` gave, so a chat app on another computer no longer needs the report file. It reads this server's own reports only, over HTTP too.
- MCP: page views are compact by default, since long sessions lose their oldest results: up to 40 elements above or below the screen, and the page text or element list replaced by a note when unchanged since the last view (the refs stay the same). `detail: "full"` on `browser_action` brings everything back, and `get_page` shows everything by default.
- The Google tag's own consent state (`google_tag_data.ics`) is recorded on every step where it changes: per consent type the default and the update it holds, whether it applied a default and an update, whether the default came late and whether `wait_for_update` ran out. It shows how the tag sees consent wherever it was set, including a consent platform's GTM template, which never shows in the dataLayer. The Consent Mode card shows it per run and MCP step results show each change.
- Fixed: on sites whose consent platform sets the Consent Mode default through a GTM template, `consent_default_missing` was reported although the Google tag had a default. The default, its v2 signals, a late default, the step consent was granted and a re-grant after a reject are now also read from the Google tag's own state.
- New check `consent_default_not_applied` (warning): the page pushed a Consent Mode default the Google tag never applied, for example as a plain array instead of through `gtag()`, so its tags ran without one. This is the case where Tag Assistant says Consent Mode is not configured.
- Efilli is recognised. The consent scenarios answer it through its own SDK (accept, reject, and analytics only when Efilli's own Consent Mode integration is on, using the category it maps `analytics_storage` to), its scripts count as the consent platform in the inventory, and a reject button that leaves its banner open is reported as `reject_button_failed`: banners drawn inside an open shadow root, as Efilli's is, are checked like any other. "Tümünü Reddet" is read as a reject button.
- The report names the site's consent platform in a **Consent platform** card in the Consent section and in `report.md`. For Efilli: when the site's bundle was compiled, the language whose setup is in force, the categories, whether Efilli's own Consent Mode integration is on and what each signal maps to (when it is off, the signals come from somewhere else, such as a GTM template, and the configured mapping is not in force), auto-blocking and IAB TCF. OneTrust, Cookiebot, Usercentrics, Didomi and CookieYes are named, with the date their script last changed. MCP step results and `finish_audit` say the same.
- Each step records the cookies it added, changed or removed, by name, and what the analytics and ad cookies say: the GA4 client id in `_ga`, and whether `_gcl_aw` and `_fbc` hold the click ids the landing page was opened with. Cookie values are still never stored; a changed value is noticed through a hash kept in memory until the next step. The report has a **Cookies** tab per step under **Journeys**, and MCP step results list the same.
- New check `gclid_not_stored` (warning): a Google Ads tag ran with ad storage granted, but `_gcl_aw` never held the landing page's `gclid`, so a later conversion can't be tied to the click. GA4 alone never writes the cookie and ad storage denied rightly keeps it out, so neither is flagged.
- New check `client_id_changed` (warning): the GA4 client id in `_ga` changed mid-visit, which splits one visitor into two users. A change after the visitor rejected cookies is not flagged.
- MCP: Consent Mode pings show the click ids they carried: `gclid`, `gclid=0 (redacted)` when ads data redaction blanks it, and `gclaw`, the one `_gcl_aw` holds.
- MCP: `start_audit` opens the first page the way an ad click does, as the CLI already did, so `finish_audit` checks that the campaign parameters survive redirects and reach the hits. `campaign: false` opens the URL as given, and `campaign: {"utm_source": "newsletter", "gclid": "test123"}` uses a campaign's own values.
- MCP: each step result starts with its step number, and each hit has an `[h]` number and the ids and flags GA4 sends with it (`cid`, `sid`, `sct`, `seg`, `gcs`, `gcd`, `dma`, `npa`, `_fv`, `_ss`, `_nsi`). The new `get_hit` tool shows one hit in full: every parameter its request carried, its place in a batched request, where it was sent and `gcd` decoded per consent signal. The new `get_step` tool shows an earlier step's capture again.
- `gcd` is read on GA4 hits, Google Ads conversions and Consent Mode pings: each hit's consent now includes `ad_user_data` and `ad_personalization`, and `gcd` stands in for `gcs` when a hit has none. Google Ads conversions carry their consent too. The report shows all four signals on a hit.
- A Google hit that says `ad_user_data` or `ad_personalization` was granted counts as granted, like `ad_storage` and `analytics_storage`: before the visitor chose, after a reject, and in the consent scenarios. Runs on sites that grant those two early can show findings they did not before.

## 0.20.1 (2026-11-03)

- Runs can report fewer findings than 0.20.0 on the same site: GA4's own events are no longer unplanned, and a reject that keeps essential storage granted is no longer a re-grant. A baseline written with 0.20.0 can then list those entries as stale; `--update-baseline` rewrites it.
- Fixed: a reject that left `functionality_storage`, `security_storage` or `personalization_storage` granted was reported as "the reject button does not stick". Only `ad_storage`, `analytics_storage`, `ad_user_data` and `ad_personalization` granted after a reject count as a re-grant now; consent platforms keep the others granted on "reject all".
- GA4's automatic events (`first_visit`, `session_start`, `user_engagement`) and enhanced measurement events (`page_view`, `scroll`, `click`, `view_search_results`, `video_start`, `video_progress`, `video_complete`, `file_download`, `form_start`, `form_submit`) are never listed as unplanned, in the findings or in Plan vs. site. When a plan lists an enhanced measurement event that never fired, the finding says which setting under Admin > Data streams > Enhanced measurement sends it. A planned `first_visit` or `session_start` counts as sent when a GA4 hit carries its flag (`_fv`, `_ss`), since GA4 never sends them by name, and a planned automatic event that wasn't seen is an info note instead of a missing event.
- A step waits until the tags have gone quiet: after the page loads and the network is idle, it waits until no tag, consent or tracking request and no dataLayer push came for 1.2 seconds, at most 3 seconds more, and once more for a page a delayed link only now started loading. A page_view gtag held for a consent update lands on the click that opened its page. Steps with recent tag activity take up to that much longer.
- A page_view that still arrives during a later wait or scroll, for a page an earlier step loaded and with none of its own yet, is put on that earlier step and marked late: the report shows "arrived 3.2 s late" on the hit and links to the request in the step it was sent in, and the MCP step result says where it went. A second page_view for the same page stays on its own step.
- MCP: `browser_action` and `start_audit` results no longer cut what the agent needs to read. Consent Mode commands are shown in full as `key=value`, `page_location` and `page_referrer` are never cut, in hits or inside dataLayer pushes, and a value that is cut ends in `…`. Calls to analytics and ad endpoints that carry no event the tool reads, such as Google's `ccm/collect` Consent Mode pings, are listed per step with their `gcs`, `gcd`, `dma` and `npa`, instead of only being counted in `finish_audit`.

## 0.20.0 (2026-10-25)

- Node 22 or newer is required. Node 20 reached its end of life on 30 April 2026, and the OpenAI SDK the tool installs already needed 22. `aitd doctor` and `npm run setup` say so on an older Node, and CI tests on Node 22 and 24.
- The HTML report and `plan.html` take the look of Tally, the Analitik İşler design system, so they read as one family with analitikisler.com: navy grounds (`#f4f6fa` and white in light, `#071529` and `#0e1e34` in dark), one blue for links, focus and selected states (`#1161bb` / `#69b1ff`), Google Sans, Google Sans Flex and Google Sans Code named first with the system fonts behind them (the report still ships no font files), 2 px chips and badges, 4 px buttons and inputs, 6 px cards, 1 px rules and no card shadows. Labels that were set in capitals are in sentence case.
- Severity colours follow the design system: broken, warning and ok are its red, amber and green, info is its blue (a fixed value, so a white label never recolours it), and risk keeps a plum of its own so it stays apart from broken where only a dot or a rule shows. Owner, platform, viewport and consent colours keep their hues, retuned for the navy grounds. Every text colour passes 4.5:1 and every mark 3:1 in both themes; `docs/design/visual-system.md` lists the values and ratios.
- White label: both themes now check the brand colour the same way. The link colour is darkened (light) or lightened (dark) in the brand's own hue until it reads at 4.5:1 on the card, the page, the hover ground, the well and the brand's own tint, and the colour of the tab and rail rules, focus rings and pressed filter edges until it reaches 3:1 on them. A pale yellow such as `#ffe066` no longer gives light links at 4.39:1 on their tint and a focus ring at 1.3:1 on white, and a dark navy brand no longer gives a focus ring that disappears into the dark card. A colour that already reads, such as `#0a7d5a`, is unchanged. The PDF page footer uses the report's font and muted colour.
- Without the Google Sans family, which most readers do not have, the score sits in the middle of its ring whatever face the system lends, and a score line that wraps keeps its points and chips beside its first line instead of halfway down. `docs/design/visual-system.md` lists what macOS, Windows, Linux and Android show in its place. On Windows 11 the stacks reach Segoe UI Variable, so labels keep their medium weight. The Summary's score lines stack below 1100px instead of 900px, so an event name no longer splits across lines with the rail open on a mid-width screen. A journey's name in the Summary's Journeys card no longer breaks in the middle of a word.

## 0.19.0 (2026-10-25)

- New brand: the tool's name is written `ai tag debugger`, lowercase, wherever the reports, `plan.html`, the README, the MCP registry listing and the GitHub Actions examples show it. The reports and `plan.html` carry the new lockup with its red point, the ai mark on phones, the shared ai favicon, and the Analitik İşler master logo with its red point and three bars in the byline and footer. The logos take the page's text colour in light, dark and print, with only the point in red. The "broken" red is the brand's one red, `#C12D30` in light and `#FA6B6D` in dark. The `aitd` and `ai-tag-debugger` commands, the npm package and the config keys are unchanged.
- Fixed: dependencies with published advisories are updated: zod to 4.6.7 (the minimum is now 4.6.6), and body-parser, fast-uri and ip-address, which the MCP server's HTTP mode uses. `npm audit --omit=dev` reports none.
- Fixed: on macOS, a page load whose connection dropped is now tried once more, as on Linux; Chromium's error page could end the load or its retry with "interrupted by another navigation to chrome-error://chromewebdata/".
- Fixed: the GitHub Actions examples and the cron script pin 0.19.0. The deploy example pinned 0.6.3, which writes no `junit.xml` for its upload step.
- Development: the brand guide and its assets are in `brand/ai/` (a copy of `design/13-ai-brand` from the analitikisler.com repo), the retired orange set is in `brand/retired/`, and `node scripts/brand.js` embeds the assets into `src/brand.js`.

## 0.18.0 (2026-10-19)

- The HTML report was rebuilt as an inspector: a collapsible rail with seven sections (Summary, Findings, Journeys, Consent, Coverage, Inventory, Run), one screen at a time. The Summary is a score ring banded red, amber and green, the verdict, up to three lines saying what cost the points, status chips that open the findings pre-filtered, and six cards about the run. Findings have a filter bar (severity, owner, platform, journey, viewport, search) over failed, unverified and passed groups, every row collapsed and opening into Evidence, Fix, Where and Verify tabs. Journeys show the steps by page title on the left and the selected step's Hits, Data Layer and Requests tabs on the right, with a consent chip on every hit. Every card starts collapsed except the Summary; every section, filter and card has its own URL. With a model, the Summary shows its one-line headline and an AI summary card in Findings keeps its points and its "worth checking" list; a route that differs from the last run is named under the Run facts. Severity is never colour alone, one hue per kind of chip, light and dark mode, keyboard (`[` folds the rail, `1`–`7` jump), no horizontal scroll on phones, and the stacked no-JavaScript document is the print layout. Design notes and the mockups it was built from are under `docs/design/directions/`.
- `plan.html` uses the same stylesheet and chips as the report.
- The Trend table's last column is labelled "Problem points": it is the weighted count of open problems per run (lower is better), not the 0–100 data quality score.
- Fixed: in `report.md`, the link under a finding with no platform (a journey that did not finish, no Consent Mode default) or under a second finding with the same platform, event and check now opens its card in `report.html` instead of the Summary.
- Fixed: a `value` that is not a number (an unresolved template, a product name) showed as `NaN` in the platform parity table; the report now shows the text the tag sent, and a number on one platform against text on the other counts as a value difference.
- Development: the HTML report lives in `src/html/` (one module per section, the stylesheet and the hashed script as constants); the real demo capture is a test fixture; the design record under `docs/design/directions/` holds the UX research, the four directions with their rationales, and the chosen mockup.

## 0.17.0 (2026-10-19)

- The report opens with a verdict. A deterministic sentence names the lead problem and where it is ("purchase tracking is broken on mobile"), with a data quality score whose weights are printed next to it, so a run without an AI model still says what matters first. The same verdict heads report.md, the CLI output, `summary.json` and the Slack and email alerts.
- The HTML report was rebuilt: a verdict block with count tiles, "What to fix first" grouped by owner with the points each fix recovers, finding cards with a stable id, impact, cause, evidence, fix, where and how to verify, a journeys view with the hits per step, consent scenarios with a reason per cell, expected-versus-observed and platform parity tables, conversion integrity, plan coverage and a trend card. Severity is never colour alone, platform icons are one inline sprite, system fonts only, light and dark mode, keyboard and screen-reader friendly, no horizontal scroll on phones, and print opens only the flagged steps: the demo report is 22% smaller and prints on 21 pages instead of 55.
- Every check has a plain-language consequence and a fix direction in both languages, shown when no model explanation is available, and a category (money, legal or hygiene). Finding texts name platforms as GA4 and Meta rather than their keys.
- `report.md` follows a fixed shape within about 120 lines: verdict, counts, changes since the last run, trend, priorities by owner, the top findings in full, consent, what passed, journeys and flagged steps, inventory. The timeline stays in `timeline.csv`.
- Trend over runs: each saved run updates `aitd/<domain>/history.json`; the report, the CLI and the alerts show the direction, a sparkline, problems open longest and problems that flap. `aitd history --site <url> [--limit n] [--json]` prints the series.
- Alerts carry the verdict, the direction with a sparkline, flapping problems and "was: …" for fixed items.
- `summary.json` names the run folder as `run` and lists file names relative to it, so a summary uploaded as a CI artifact reads the same on any machine. With `--fail-on never`, `junit.xml` no longer marks an unfinished journey as a failure.
- A baseline written for another site prints a warning, and a problem accepted on some viewports only is reported as partially accepted and still counted.
- Every completed run saves its steps as `steps.json` in the run folder. `--scripted` replays the last completed run's steps for a journey that has none of its own, so after one run with an AI model the routine CI run needs no model at all.
- `--concurrency <n>` (config `concurrency`, MCP `run_audit` `concurrency`): journeys and consent scenarios run side by side, each in its own browser, up to 8 at once. Default 1. On the demo shop, 4 runs plus consent scenarios take 17 seconds at 4 instead of 41 at 1.
- Baseline of accepted findings: `--baseline <file>` (config `baseline`) marks known findings as accepted, so they are listed in the report but left out of the counts and the exit code. `--update-baseline` writes the file. Stale entries are reported, never removed.
- `junit.xml` and `summary.json` are written with every run. The JUnit file fails the same findings as `--fail-on`, so GitHub, GitLab and Jenkins show findings as test failures; `summary.json` carries the counts, journeys and findings for scripts. The GitHub Actions examples upload `junit.xml`.
- The config and the measurement plan are checked against a schema when they are read. A wrong viewport, step action, platform or type stops the run before the browser starts with the field name and the allowed values; an unknown key gives a warning with a "did you mean" suggestion.
- With a `gtm_container`, each tag under a broken finding now says whether its trigger fired and why not, evaluated from the captured dataLayer: no push with that event, a condition such as `ecommerce.value greater than 0` that the push failed, an exception trigger, a paused tag, or a consent type that was denied. No AI model is needed.
- Transient failures are retried: model requests on 408, 409, 429, 5xx and dropped connections (the Anthropic and OpenAI SDKs' own retries, set to 3; a bounded retry with backoff and `retry-after` for Gemini), and a navigation that fails with a network error or a timeout is tried once more. A URL the host guard refuses is never retried.
- `aitd doctor` checks Node, the Chromium build Playwright expects, the AI keys, the data folder and, with `--site`, that the host resolves.
- Run history: `src/history.js` reads the site's run folders (and a small `history.json` index kept per site) into a finding timeline, a trend series, open-longest and flapping lists, and journey stability. Report metrics: `src/metrics.js` computes a deterministic verdict, a quality score with documented weights, plan coverage, journey funnels, platform parity, consent compliance, conversion integrity and timing from the captured data.
- Fixed: a CSV plan import without a `user_properties.csv` beside it crashed with a ReferenceError instead of warning.
- Development: `npm run lint` (ESLint, also in CI), `npm run test:unit` for the browser-free tests, an i18n parity test, a prompt-injection regression test, CONTRIBUTING.md, SECURITY.md and CLAUDE.md. Design review of the report under `docs/design/`: brief, copy guide, UX audit, IA spec, accessibility checklist, Markdown spec, visual system and a single-file prototype.

## 0.16.0 (2026-10-17)

- Campaign checks (`campaign_checks`, on by default): each run opens the first page like an ad click, with UTM parameters, `gclid` or `fbclid` (or the ones already in the start address), and reports when a redirect drops them or the hits show a page address without them. Set `campaign_checks` to `false` to open the plain address.
- Server-side checks: one event ID reused on two different events is flagged, and so is a Meta event ID that doesn't match the `event_id` on the GA4 hit a server container forwards. A server container is noted as an info finding.
- GTM container awareness: with `gtm_container`, each broken event names the tag that sends it and the trigger it fires on, without an AI model.
- White label: the `report` setting takes a `name`, `logo`, `color` and `pdf`. A name or logo replaces the Analitik İşler branding in the HTML report, and a small AI Tag Debugger logo and credit stay. `pdf: true` also writes `report.pdf`.

## 0.15.0 (2026-10-17)

- The first run learns the plan. When a site has no saved plan, `aitd run` lists the events it already sends and asks whether to save them as its plan. Add `--yes` to save without asking; in a script without `--yes`, nothing is saved.
- With `--against`, the report header says how the plan changed since the version before it: `Plan changed since <id>: 1 added, 0 removed, 2 changed`, or `Plan unchanged since <id>`. Each change is listed. `capture.json` has the same comparison under `planChanges`.
- `aitd plan import` reads Google Sheets downloads: the events CSV with its `<Doc> - user_properties.csv` beside it, and checkboxes as yes and no (TRUE and FALSE).
- Consent scenarios: each audit opens the start page once per consent choice (accept all, reject all, analytics only) and shows the hits each tag sent after each choice. Analytics only works with OneTrust and Cookiebot. Set `"consent_scenarios": false` in the config to turn them off.
- Tag inventory: the report lists every vendor the site sent requests to, first or third party, the pages it was seen on, and its cookie names (never values). Each network call in `capture.json` now has a `pageUrl`, redacted unless `keep_bodies` is on.

## 0.14.0 (2026-10-17)

- The MCP server has a `what_changed` tool that returns only the "since last run" diff for a site: what was fixed and what is new, without browsing or an AI.
- Alerts: `notify` in the config sends the "Changed since last run" diff to Slack and/or email (`SMTP_URL`) after each saved run.
- Scheduled runs: GitHub Actions and cron templates in `examples/` keep the run history between runs, so "Changed since last run" works on a fresh runner.
- Repeat runs start from the route the last completed run took, so the AI goes straight to the goal. Only for the same goal, and only for AI runs.
- `--model cheap` picks a small, inexpensive model for each provider, for routine CI runs.
- Cloudflare Workers AI is a built-in provider, set with `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.

## 0.13.0 (2026-10-17)

- Each journey step has a **Timeline** tab: every dataLayer push, the GTM event it raised (or the consent command), then the platform hits it caused. Hits with no push are listed last.
- Findings are grouped by who fixes them (Developer, Tag Manager, Marketing). Each one has a **How to verify** list linking to the tool that shows the fix: Tag Assistant, GA4 DebugView, Meta Test Events, TikTok Pixel Helper or the Consent Mode guide.
- When the AI took a different route through the site than in the last run, the report header names the journeys, and the Changed since last run section lists the pages before and after.
- Platforms are detected automatically: a platform the site sends to is checked from its first request. No flag needed. Choosing platforms with `--platforms` or `providers` turns detection off.
- New platforms: LinkedIn Insight Tag, Microsoft Advertising UET and Criteo OneTag (events are read); Adobe Analytics, Matomo and Piwik PRO (page views, links, goals, site search and ecommerce orders); Microsoft Clarity and Hotjar tag loads, which name the project or site id.

## 0.12.0 (2026-10-16)

- The HTML report uses the Analitik İşler design system and the new ai tag debugger logo. The large title is now a compact `Site: example.com` line.
- Overview has a "This run" card: platforms checked, AI provider and model (or off), plan, journeys, viewports, language and version.
- Platforms show their icons instead of colored squares, in findings, events, steps and tables.
- Each journey opens with a Consent card: the Consent Mode default and every update, one tile per signal, granted or denied.
- Fix: no "not in the measurement plan" finding when no plan is attached.
- Fix: the server-side note only mentions Meta and TikTok when they were checked.
- Fix: no "Run without --no-ai" text on AI runs or on info findings.
- Fix: switching tabs no longer shifts the page sideways.

## 0.11.3 (2026-10-16)

- `aitd` and `aitd --help` end with the AI a run would use: `AI: anthropic (claude-opus-5-5) via Cloudflare AI Gateway · also set: gemini (pick with --provider)`, or `AI: no key set`. The first line of a run names the other keys too.
- Vercel AI Gateway: set `AI_GATEWAY_API_KEY` and pick any model it offers with `--model <provider>/<model>`, e.g. `google/gemini-3.6-flash`. The default is `anthropic/claude-opus-5.5`.

## 0.11.2 (2026-10-16)

- Fix sentence requests (`aitd "check my GA tags"`) failing with a 400 "Invalid schema" error from the Anthropic API. The request schema now writes optional values in a form Anthropic, OpenAI and Gemini all accept.
- When `AI_GATEWAY_URL` is set, the first line of a run says so: `Using anthropic (claude-opus-5-5) via Cloudflare AI Gateway`.

## 0.11.1 (2026-10-16)

- Set `AI_GATEWAY_URL` (and `AI_GATEWAY_TOKEN` if the gateway has authentication on) to send Anthropic, OpenAI and Gemini calls through Cloudflare AI Gateway, for logs and cost tracking. Unset, nothing changes.

## 0.11.0 (2026-10-16)

- Every saved run is compared with the site's previous run. The report opens with a "Changed since last run" section (`2 events fixed, 1 new problem`) that lists what was fixed and what is new, by plan coverage when both runs used `--against` and by health findings otherwise. The first run says there is nothing to compare yet. No new flag; the result is also in `capture.json` under `changes`.
- A plain sentence can be a request: `aitd "check my GA tags"`. The sentence becomes a fixed command through the AI provider, or a keyword matcher when no key is set. aitd prints the command and asks before running it; `-y` skips the question. An unclear sentence gets one short question back. A sentence that names no journey, goal or plan asks what to test, and suggests the site's latest plan when it has one.
- `aitd plan --topic <name>` limits a plan to one kind of event: `custom-events`, `ecommerce`, `forms` or `consent`. Sentences such as "what custom events does my site need" use it.
- The MCP server has a `make_plan` tool that drafts a tracking plan for a site, with an optional topic. Chat apps use it when a user asks what a site should track, and `run_audit` or `finish_audit` checks the audit against the plan.

## 0.10.0 (2026-10-16)

- Plan, then audit. `aitd plan --site <url>` drafts a measurement plan in its own folder, `aitd/<domain>/plans/<id>/`: the events a site should send, with a description, the page and element that trigger each one, its parameters (custom ones marked) with example values, and suggested user properties. Events the site already sends are marked `seen`. It browses one page of each type (home, a category, a product, cart, first checkout step, search, sign-up and contact forms) without paying or submitting personal details, and prints the page types it found and the ones the site doesn't have.
- `aitd run --against <plan>` checks a run against a plan. `<plan>` is `latest`, `first`, a plan ID or a path to a plan file or folder; with `--against` alone the journeys are derived from the plan's trigger pages (at most six), and with `--journey` or `--goal` only the events expected on that flow are checked. The run records the plan ID in its report. The same option works on the `run_audit` and `finish_audit` MCP tools.
- The report has a "Plan vs. site" section for runs with `--against`, at the top of `report.html` and `report.md`, with a coverage score (`Coverage 7 of 11 (64%), 2 events not checked`). Each planned event is marked Implemented, Missing, Missing params, Wrong values, or Not checked, and unplanned events are listed. The same results are written to `plan-check.json`. Without a plan the report is unchanged.
- Each plan folder has a `plan.html` page showing its events, parameters, user properties and the consent-mode flag.
- `aitd plan list --site <url>` lists the plan IDs for a site. `aitd plan export <plan> --site <url>` writes a plan to `plan.xlsx` (or `events.csv` and `user_properties.csv` with `--format csv`), and `aitd plan import <file> --site <url>` saves an edited spreadsheet as a new plan. Import never changes an existing plan; errors name the tab, row and fix.
- Runs are saved in `aitd/<domain>/runs/<id>/` (report, timeline, capture and plan check) with IDs in local time. `--data-dir <dir>` moves the `aitd/` folder; it replaces `run --out`, which still works as a hidden alias for one minor version.
- The help is redesigned: a short `aitd --help` with the commands and three examples, and one help text per command that lists the essential options first. `--no-ai` now implies `--scripted`, and the missing-key error names the environment variables to set.
- `aitd plan --site` prints the page types it found, and `aitd run` without `--journey`, `--goal`, `--against` or journeys in the `--config` file stops before the browser or the model starts, so a run can't wander and spend API usage.
- Fixed: `npm test` no longer keeps running for about 15 minutes after the MCP tests. A refused `finish_audit` now says the audit is still open and to call it again.

**Breaking changes**

- The default output folder is now `./aitd`. Runs and plans are no longer written to `reports/`.
- `aitd plan --from` is removed. Draft a plan with `aitd plan --site <url>` instead.
- `plan --out` and `plan --force` are removed. Each plan is saved in a new folder, so nothing is replaced.
- `run --out` is replaced by `--data-dir <dir>`.
- `--providers` is renamed `--platforms`. The old name still works for one minor version and prints a note.

## 0.9.0 (2026-10-15)

- `aitd run ... --save-steps <file>` writes the steps each journey took into `journeys[].steps` of that config file (creating it if needed, and adding the run's plan when the config has none). A later `aitd run --config <file> --scripted --no-ai` repeats them with no AI model or API key. A journey run on several viewports keeps the steps of its first viewport.
- New purchase checks: a purchase sent with a value that is 0, negative or not a number (`purchase_value_invalid`), a currency that isn't a 3-letter ISO code such as USD (`purchase_currency_invalid`), or no items (`purchase_items_empty`). GA4 and Meta reporting the same order with a different value or currency is flagged as `purchase_mismatch`; purchases are paired by order ID, or taken as one order when the journey has a single purchase on each.

## 0.8.2 (2026-10-15)

- A journey that fails with an error, such as the AI provider's API refusing a request or the browser crashing, no longer ends the whole audit. That journey is marked unfinished with the error as its note, what it captured until then is kept, the other journeys still run, and the report is written. This applies to the CLI and to `run_audit` over MCP.
- A Consent Mode default pushed after the first Google hit is now reported as late (`consent_default_late`) when both happen on the same step, such as the start page. The check used to compare only step numbers, so it missed this. Only Google hits count, since Consent Mode only governs Google tags.
- An unknown viewport, given with `--viewport` or in the config's `viewports`, now stops the audit at once with a message listing the allowed values (desktop, mobile). Before, it failed only when the browser started for that journey, after the model was set up and earlier journeys had run.
- `ai-tag-debugger --version` (or `aitd -v`) prints the installed version.
- New short command `aitd`, an alias for `ai-tag-debugger` installed alongside it.
- For contributors: `npm run setup` checks the Node version, installs the dependencies and Chromium, and says whether an AI provider key is set. A dev container (`.devcontainer/devcontainer.json`) runs it, so VS Code and Codespaces open the repository ready to run.

## 0.8.1 (2026-10-15)

- A run with no AI provider key set now stops at once with a message naming the keys to set and the `--scripted --no-ai` option, instead of starting the browser and failing at the first step with the SDK's "Could not resolve authentication method".
- Over MCP, `run_audit` with `scripted: false` and no key returns an error that tells the chat app what to do next: call it again with `scripted: true`, or browse with `start_audit`. It doesn't mention CLI flags.
- The README points to `ai-tag-debugger --help` for the full list of commands and options.
- `npm run demo` replays the demo shop with no AI model (`--no-ai`), so it works without an API key.

## 0.8.0 (2026-10-14)

- The browser installs itself the first time an audit starts, so connecting the MCP server no longer needs a separate `playwright install` step. Progress goes to stderr.
- Listed in the official MCP Registry as `io.github.analitikisler/ai-tag-debugger` (`mcpName` in package.json, `server.json`).
- The README has one-line and one-click setup for Claude Code, Cursor and VS Code.
- The MCP server reports its real version instead of a fixed 0.6.3.

## 0.7.9 (2026-10-14)

- A planned event is found under the name the site uses: `dl_add_to_cart` (Elevar), `addToCart` and `Add To Cart` all count as `add_to_cart`, and similar variants of the other ecommerce events too. Sites like these no longer get a false "missing add_to_cart". A plan event can list more names in `aliases`.
- A required parameter is also found under its usual other name (`products` for `items`, `revenue` for `value`, `order_id` for `transaction_id`).
- The plan coverage table in the report uses the same matching.
- Server-side tagging is recognised where the browser can see it. A GA4 hit to a server container (server-side GTM, Stape, Elevar) is marked server-side, a hit through Google tag gateway (`/g/c`) is not, and requests to Stape and Elevar hosts show in the timeline. An info finding lists, per platform, which events went server-side and which went from the browser. The report tags server-side events.
- Meta (`eid`) and TikTok (`event_id`) event IDs are read from the browser hit. The duplicate check no longer flags hits that repeat one event ID, since the platform counts those once.
- New info finding when a server-side setup is seen and a Meta or TikTok browser event has no event ID, so the platform can't match it to its server copy. Meta Conversions API and TikTok Events API requests themselves are sent server to server and can't be seen from the browser.
- New parsers for the Pinterest tag, Snap Pixel, Klaviyo onsite events and Hotjar API calls. Pinterest, Snap and Klaviyo hits show their event name, id, value fields and, when present, the hashed or plain user data they send (redacted like Meta's). Hotjar shows the site id.
- A Meta hit now shows `event_id` (`eid`), the value a Conversions API copy must repeat to be deduplicated, and its advanced matching fields (`ud[...]`).
- Klaviyo is a selectable provider.
- Consent Mode v2: the report flags a default that leaves out `ad_user_data` or `ad_personalization`, and an accept whose update does not grant them.
- New `decline_cookies` journey (also `decline`, `reject`): the AI rejects all cookies, browses on, and the report checks that nothing is sent afterwards. It flags ad pixels and Google hits that claim consent after the reject, a Consent Mode update that grants consent after it, and a banner that is still showing after the reject click. Clicks carry `rejects_consent`, like `accepts_consent` for accepting; replays keep it.
- Tracking cookies (`_ga`, `_fbp`, `_gcl_*`, `_ttp` and similar) are noted with the step that set them, by name only. Ones set before the visitor chose, or after they rejected, are flagged.
- More consent platforms are recognized as banners that block a click (Osano, Iubenda, Complianz, CookieFirst, Axeptio, Sourcepoint, TrustArc, Borlabs, Klaro, Termly and others) and as consent requests in the timeline (Didomi, Quantcast, TrustArc, Sourcepoint, Iubenda, Termly and others).

## 0.7.8 (2026-10-14)

- Unnamed TikTok pings are left out of the duplicate check. TikTok sends them on its own timing, so their count changed between a save and its replay without the site changing.
- A replay skips a malformed address in a recording instead of stopping, and reads the recording once.

## 0.7.7 (2026-10-14)

- A replay answers a request from the recording when the address only differs by a timestamp (`_=1791977697130`, `ts`, `timestamp`, `cb`, `nocache`). Magento sites reload the basket this way after "add to basket", so the replay never got the answer that makes the page send `add_to_cart`. Exact matches still come from the recording as before.
- A click found without a saved path no longer keeps its text when it looks like an email address or phone number.

## 0.7.6 (2026-10-14)

- `replay` says when a saved click was found by its text rather than its saved place (`~` lines), since that may not be the element that was saved.
- Only clicks fall back to their text. Typing into a field or choosing an option uses its saved place only.
- A click's text is not saved when it looks like an email address or phone number.

## 0.7.5 (2026-10-14)

- A saved click keeps the element's text as well as its path through the page. When a replay finds nothing visible at that path (a banner or overlay shifted the layout), it clicks the element with that text instead. Sites saved before 0.7.5 have no text to fall back on; save them again to use it.

## 0.7.4 (2026-10-14)

- Saving a site no longer fails on pages that keep a request open after they are left (a GA4 hit to `www.google.com/g/collect`, for example). The recording waited for it until the 30-second limit and was then skipped, so the site was not saved. The browser's pages are now closed before the recording is written.
- Fewer test hits from popups reach the real account while a recording is written.

## 0.7.3 (2026-10-13)

- `replay` no longer crashes with `NavigationAbortedError: net::ERR_BLOCKED_BY_CLIENT` when a saved page redirects to another site. The redirect is refused again, so the journey stays unfinished as it was saved, and the other sites are still replayed.
- Tracking hits sent while the browser closes are answered locally again on normal runs. In 0.7.2 the routes were removed before closing, so a hit sent at that moment could reach the real account. They are now removed only on `replay`, which never goes online.

## 0.7.2 (2026-10-13)

- **GA4 and Google Ads hits sent through Google tag gateway are captured.** Sites using the gateway send GA4 to a short path on their own domain (`/<prefix>/ag/g/c`, `/<prefix>/ga/g/c`) and Google Ads to `/<prefix>/as/p/c/<id>/`. These were neither recognized nor answered locally, so their events were reported as missing and the audit's visits reached the site's real accounts. A `/g/c` path counts as GA4 only with a GA4 measurement id (`tid=G-…`).
- Google Tag Manager and gtag.js loaded from the site's own domain are labelled as such in the network timeline.
- Two more Google pings are answered locally instead of reaching Google: `www.google.com/measurement/conversion` and `google.<tld>/ads/ga-audiences`.
- Saved sites also leave out cookies named like a login or token (`auth_token`, `sid`, `csrftoken`, …) and cookies holding an email address, even when they aren't HttpOnly.
- Writing a saved site's recording can no longer stall a run: the page is left first, so what it is still loading is cancelled, and after 30 seconds the recording is skipped (the site is then not saved). The log says when the recording is being written. Reading the browser's cookies at the end of a journey has a time limit too.
- `replay` no longer crashes with "Target page, context or browser has been closed" when a request is still being answered as the browser closes.
- A saved journey whose start page could not be opened (a redirect to another site, a bot check) can be replayed; it stays unfinished with its saved note.
- When a site can't be saved, a `site.json` from an earlier save is removed so it can't be replayed against the new recordings, and `run` exits with code 1.

## 0.7.1 (2026-10-13)

- A page whose script stops responding after a step can no longer stall a run. Reading the page now has a 1 minute limit too, and when it runs out the journey ends as incomplete with a note. Before, only the model call and the browser action itself had a limit.
- When a saved site's recording can't be cleaned, a warning now says so before the file is deleted.

Replays of saved sites are closer to the saved run, after the first save of 18 real shops:

- Scripted runs, and so replays, wait 3 seconds after the last step, so tags that send a moment after the last click (GA4 batches events) are captured as in an AI run.
- A step that failed in the saved run is tried again on replay without ending the journey there.
- A journey the AI could not finish (no cart, a bot check) stays unfinished on replay, so its missing events are not reported as broken.
- Cookies the server sets for the page's scripts, such as a country, are kept in the recording; HttpOnly cookies, where sessions and logins live, are still left out. Some sites don't render without them, for example a cookie banner that never appears.
- Images, fonts and video left out of the recording get an empty answer on replay instead of failing, since a failed image can stop a script.
- Requests that had no answer yet when the browser closed are left out of the recording. On replay they made the page that asked for them again never finish loading.
- A site whose recording is missing (the browser closed early) is not saved, and `replay` reports a saved site it can't replay and goes on with the next one instead of stopping.

## 0.7.0 (2026-10-12)

Fixes from the first audit run across 18 real shops.

- **GA4 hits with a `gaf` parameter were missed and sent to the real GA4 property** (since 0.6.2). Some sites send `gaf=2` on every normal hit, so `view_item`, `add_to_cart` and others were reported as missing, and the test visits reached the site's analytics. Only copies to `www.google.com` and `doubleclick.net` are now left out, whatever their parameters, and every GA4 request is answered locally again.
- More Google tag pings are answered locally instead of reaching the real accounts: Google Ads remarketing (`www.google.com/rmkt/collect`), Merchant Center (`merchant-center-analytics.goog/mc/collect`), the Google tag's `/g/s/collect`, and consent mode pings on any host, including Google tag gateway paths on the site's own domain (`/<id>/gs/ccm/collect`).
- One browsing step can no longer stall a run: a model call that doesn't answer within 3 minutes, or a browser action that doesn't finish within 2, ends the journey as incomplete with a note.
- **Saved sites and `replay`.** `run --save-site <dir>` also saves every response the site sent (as a Playwright HAR file per journey and viewport, without tracking requests, cookies sent or set, authorization headers, form bodies, or requests with user data in their address) and the steps taken. `replay <dir>...` audits those pages again offline, with no network and no AI model, and lists findings that are new or gone. It exits with code 1 when any changed; `--update` makes the new findings the expected ones. Steps the AI took by ref are saved as CSS paths, or as visible text inside iframes. Images, fonts and video are left out of the recording; when the browser closed early, there is no recording to clean instead of an error.

## 0.6.3 (2026-10-12)

- The audited site's own email address in a `mailto:` link or a link field (`link_url`, `link_text`, `gtm.elementUrl`, `gtm.elementText`), such as the contact link in a GTM `gtm.linkClick` push, is no longer reported as unhashed user data or redacted. An own-domain address anywhere else, and every named user data field (`email`, `user_data`, `em`, …), is still redacted and reported.

## 0.6.2 (2026-10-12)

Fixes from Bahadır's audit of analitikisler.com.

- GA4 resends (`gaf=1`, which gtag.js sends when it thinks the first send was lost) are not counted as hits on any host. Copies to `www.google.com` are labelled "Google Analytics (resend)" instead of "server-side".
- The duplicate check counts per page load (GA4's `_p`, or the page address). A step that opens a new page no longer adds the previous page's last `page_view` to the new one.
- A `page_view` sent while its page unloads is filed under the step that loaded that page, not the next step. A `page_view` for the page that is still open (for example GTM resending it after consent) stays in the step that sent it.
- dataLayer entries holding DOM elements or objects that refer to themselves (such as GTM click events) are kept, with the element shown as `<tag#id>` and only true cycles cut, instead of becoming "[object Object]".

## 0.6.1 (2026-10-12)

- GA4 events were reported as "sent 2 times" on sites with Google signals or ads features. gtag.js also sends a copy of those events to `www.google.com/g/collect` (or `doubleclick.net`), which GA4 doesn't count. Those copies are now still answered locally and listed under network requests, but no longer counted as hits. Requests to `analytics.google.com` still count: it is a primary GA4 endpoint.
- GA4 requests answered locally showed as "failed" in the network list, because Chromium reports answered keepalive requests as aborted. They now show the 204 the page received.
- Hits are read as each request is sent, rather than when it is answered. A request sent while the page navigates away is then still counted, even if it is cancelled before it can be answered. Requests the private-network guard stops are taken back out and shown as "blocked".

## 0.6.0 (2026-10-10)

- **Report v3.** The HTML report has four tabs: Overview, Findings, Journeys, and Scope and plan. They switch with the URL hash, so links work across tabs and every view can be shared. Still no scripts; printing shows everything.
  - Journeys show one journey at a time: a step list on the left and the selected step (with its Events, dataLayer and Network tabs) on the right. A journey opens on its first step with a problem.
  - Finding cards have a severity icon and color, the platform and how many journeys and steps they cover, an impact callout, numbered fix steps and "Where" chips that open the step.
  - Findings can be filtered by severity. Warnings are yellow and risks orange.
  - The Scope and plan tab has a plan coverage table (each planned event on each journey: sent, not sent, or not expected) and the providers table with request counts. It replaces the "Matching the plan" list.
  - Type sizes are 14, 12 and 24 px.
- **Logos.** The AI Tag Debugger logo is in the header, with "by Analitik İşler" on the right and the Analitik İşler logo and an open source credit line in the footer. Each has a dark version, and there is a favicon. They are embedded in the report, and the MCP report server's CSP now allows `img-src data:` for them. `--no-branding` leaves the Analitik İşler parts out.
- The AI is asked to mark numbers with `**…**` and names with backticks. The report shows those as bold and code and escapes everything else.
- The report's top line reads "AI tracking audit" ("Yapay zekâ ile izleme denetimi" in Turkish) instead of "Tracking QA report".

## 0.5.2 (2026-10-09)

First release on npm as `@analitikisler/ai-tag-debugger`. The test script now also runs on Node 20.

Fixes from the review of 0.5.1.

- Meta's newer advanced matching fields (`udff[em]`, `udff[ph]`, …) are redacted like `ud[…]`.
- dataLayer pushes are redacted too: email and phone fields, everything under `user_data` (including `gtag("set", "user_data", …)`), and email-like values. Page data with similar names, such as `page.city`, is kept. Unhashed user data in the dataLayer is reported as a warning: it is a valid setup for Google enhanced conversions, but every other tag on the page can read it. `--keep-bodies` keeps pushes as they were.
- Any value that looks like an email address is redacted, whatever its field is called (for example `ep.customer_email`).
- In bodies cut at the 32 KB limit, a value left open at the end is dropped, and numbers (such as a phone number sent as a number) are redacted by field name.

## 0.5.1 (2026-10-09)

Fixes from the review of 0.5.0.

- **User data for ad matching is redacted** before requests are stored or shown: emails, phone numbers, names, addresses and user ids in GA4 and Google Ads enhanced conversions, Meta advanced matching (`ud[*]`) and TikTok `context.user`, in URLs, POST bodies and hit parameters. Each value becomes `[redacted: N chars, looks hashed]` or `[redacted: N chars, plain]`, and plain values are reported as a personal data risk. `--keep-bodies` or `"keep_bodies": true` stores requests as sent.
- Stored request bodies are capped at 2 MB per journey on top of 32 KB per request. Requests past the limit say so in the report.
- Without `--providers`, the providers named in the measurement plan are added to the defaults. Plan platforms are compared in lower case, so `"GA4"` matches. Planned events for providers that were left out are listed in an info finding instead of disappearing.
- `report.md` escapes the report title and journey ids like the other fields.

## 0.5.0 (2026-10-09)

- **Report v2.** Every step has three tabs: Events, dataLayer and Network requests. They replace the per-event tabs and the "Other dataLayer pushes and network calls" box. Events and requests can be filtered by source (GA4, Google Ads, Meta, TikTok, …), with only the sources in the step offered. Still no scripts.
- Each event shows its parameters, consent, a Source box (the matched dataLayer push and the request with host, method and status) and, when a finding points at it, a note saying what is wrong.
- GA4 item strings (`pr1`…, including `k0`/`v0` custom item parameters) and dataLayer `ecommerce.items` are shown as item cards.
- Network requests are decoded into parameter tables with a `?` tip on each parameter (a GA4, Google Ads, Meta, TikTok and X glossary in English and Turkish). Event parameters come first; session, device, page and consent parameters are collapsed. The raw request is kept under "Raw request".
- GA4 batched POST bodies and TikTok JSON bodies are now recorded (up to 32 KB per request), so the Network tab shows every event in a batch.
- The AI summary is structured: a headline, a ranked list of issues with severity tags, and "Not in the findings list, but worth checking". Each explanation has an impact line and numbered fix steps. Findings are grouped by severity and are collapsible, and evidence is shown as a table. Older captures with a plain-text summary still render.
- **Choose the providers to check** with `--providers`, `"providers"` in the config, or `providers` on the MCP `start_audit` and `run_audit` tools (default GA4, Google Ads, Meta, TikTok). Requests to the others are still answered locally but are left out of the timeline, the CSV and the checks, and only counted. The report shows which providers were checked and how many requests were skipped, overall and per step. The MCP server asks the assistant to check with the user before starting.
- Basic X (Twitter) Pixel parsing: event name, pixel id, value and quantity.

## 0.4.9 (2026-10-09)

- The project moved to the `analitikisler` GitHub organization: the npm package is now `@analitikisler/ai-tag-debugger`, the repository is github.com/analitikisler/ai-tag-debugger, and `package.json` lists the repository, homepage, issue tracker and author.

## 0.4.8 (2026-10-09)

- Reports (HTML and Markdown, English and Turkish) end with a credit line, "Generated by AI Tag Debugger · analitikisler.com". The domain is a link with `rel="noopener noreferrer"`, and there are no images or tracking. `--no-branding`, `"branding": false` in the config, or `branding: false` on the MCP `finish_audit` and `run_audit` tools removes it together with the Analitik İşler logo.
- The README ends with a short pointer to the hosted version at analitikisler.com.

## 0.4.7 (2026-10-09)

- **Redesigned HTML report** in the Analitik İşler design system. Findings are cards linked to their step, there is a journey overview, and events are grouped by platform (GA4, Meta, Google Ads, TikTok, others). Each event has tabs for its parameters, its dataLayer push and its network calls. The report has no scripts, so it works under the report server's CSP and on phones down to 320px wide.
- dataLayer pushes are linked to events by name, including gtag.js array pushes and pixel aliases (Meta `AddToCart` to `add_to_cart`, `Contact`, `SubmitForm`, `Subscribe`, `StartTrial` and more). Duplicate hits are paired with their pushes in order, and finding links pick the right step when step labels repeat.

## 0.4.6 (2026-10-09)

- Fix: elements whose class merely contains "cmp" (such as Adobe AEM's `cmp-navigation` headers) no longer count as consent banners. Real consent tools are still recognized by name.

## 0.4.5 (2026-10-09)

- Cookie and consent banners (OneTrust, Cookiebot, Usercentrics, Didomi, CookieYes and fixed elements named cookie, consent, GDPR or KVKK) block clicks underneath even when they cover less than half the screen.
- Errors and notes that quote a covering element's text get the same untrusted-content treatment as the page view.
- Ad slots in `about:blank` iframes (`google_ads_iframe_*`, `aswift_*`) are skipped.

## 0.4.4 (2026-10-09)

Fixes from the review of 0.4.3's element finding and clicking.

- **No clicking through consent walls.** When something covers the element, the click is refused if the cover is a dialog, a modal, or covers at least half the screen, and the agent is told to deal with it first. Otherwise (a sticky header, a small badge), the agent clicks a part of the element nothing covers, with real mouse events. A synthetic click is only the last resort. Either way, the agent is told, and the report marks the step.
- **Exact text matches first.** Clicking by `text` tries exact matches before partial ones, only visible elements, in the order button, link, label, placeholder, then any text, on the main page before iframes. When several elements match, the agent is asked to use a ref instead of a guess being made.
- **Text reaches iframes.** Clicking by text also searches visible iframes.
- **Fewer, better iframes.** Hidden, tiny and ad, analytics or consent vendor iframes are skipped, so they don't use up the list or get clicked. "Not in view" for iframe elements accounts for the frame's position on the page.
- **Shadow DOM refs.** Old refs are cleared inside shadow roots too, so a stale element can't share a ref with a new one.
- Faster page views on big pages (the pointer-cursor scan only looks near the visible area). Fewer duplicates: `label[for]` is no longer listed separately, and the shadow-root parent check is fixed. "More elements not listed" only shows when visible elements were actually left out. A non-integer `ref` is rejected.

## 0.4.3 (2026-10-09)

The agent finds the buttons real sites build.

- **Custom controls are listed.** Besides links, buttons and form fields, the page view now includes controls built from divs and spans: role attributes, `tabindex`, and elements with a pointer cursor (such as a styled "Rezervasyon Yap" div with a JavaScript click handler). Labels also come from `aria-labelledby`, `<label for>`, image alt text and icon titles.
- **On-screen elements come first.** Elements that are actually visible at their position are listed before those out of view, and covered or clipped ones (collapsed mega menus, overlays) come last. A long menu can no longer push the button the agent needs out of the list. Up to 250 elements are listed, up from 150.
- **Iframes and shadow DOM.** Elements inside embedded frames (booking and payment widgets) and open shadow roots get refs too.
- **Click by visible text.** `browser_action` accepts `text` instead of `ref`, e.g. `text: "Rezervasyon Yap"`, matching a button or link name, a label, a placeholder, or any visible text.
- **More reliable clicks and scrolling.** A click blocked by a sticky header or overlay falls back to a direct click event. `scroll` takes `up` or `down`, and scrolls the window directly when the page ignores the mouse wheel.

## 0.4.2 (2026-10-09)

Follow-up hardening from the 0.4.1 re-review, for the HTTP MCP server.

- **DNS rebinding.** When private addresses are blocked (`mcp --http`), all browser traffic goes through a small local proxy (`src/egress.js`). It resolves each host once, refuses private addresses, and connects to exactly the address it checked, so Chromium never resolves hosts itself.
- **WebSockets.** `ws://` and `wss://` connections go through the same proxy, so the private-address block applies to them too. Non-proxied WebRTC UDP is turned off in this mode.
- **IPv6 forms of private IPv4 addresses** (NAT64 `64:ff9b::/96`, 6to4 `2002::/16`, IPv4-compatible `::a.b.c.d`, hex-form IPv4-mapped) count as private, and Teredo addresses are refused.
- README: the prompt-injection line no longer promises more than a prompt rule can, and hosted setups are advised to block private ranges at the network level as well.

## 0.4.1 (2026-10-09)

Security and robustness fixes from the first full code and security review, before the first public release.

- **Navigation limits.** The audit browser now opens only `http` and `https` pages and stays on the audited site and its subdomains. Other hosts can be allowed with `allowed_hosts` in the config, `--allow-host`, or `allowed_hosts` on the MCP `start_audit` tool. Redirects and links that leave the site are blocked and the browser goes back.
- **Private addresses blocked over HTTP.** In `mcp --http` mode, audits refuse `localhost`, private, link-local and similar addresses, for the start page, navigations and every request. `--allow-private-network` turns this off.
- **Page content is untrusted.** The page view the model sees is wrapped in `<page_content>` tags, and the prompts say that this content is data, never instructions.
- **No secrets in the browser.** Chromium starts without API keys, tokens and other secrets in its environment.
- **MCP HTTP hardening.** Request bodies are limited to 1 MB, `--token` needs at least 16 characters, the secret is compared in constant time, binding to a non-loopback host prints a warning, and reports are served with security headers.
- **Abandoned audits close.** MCP audits idle for 15 minutes are closed, and per-audit logs are capped.
- **More beacons answered locally.** Google Ads remarketing (`viewthroughconversion`, `1p-user-list`, `ccm/collect`, `td.doubleclick.net`), Meta privacy sandbox, Microsoft Ads, LinkedIn, Pinterest, Snapchat and X pixels no longer reach real accounts during audits.
- **Fixes.** A malformed `%` in a tracking URL no longer crashes the checks. An unknown viewport no longer leaks a browser. The Gemini key is read from the injected environment.
- **Report safety.** CSV cells that start with `=`, `+`, `-` or `@` are prefixed so spreadsheets don't run them as formulas, and `report.md` escapes HTML in page-controlled values.
- **Reproducible installs.** `package-lock.json` is committed and Playwright is pinned to 1.56.1. The CI example pins a released npm version, installs the matching browser, sets `permissions: contents: read` and passes one API key. The repository has its own test workflow.
- The demo shop server listens on `127.0.0.1` only and checks paths correctly.

## 0.4.0

First complete version: CLI and MCP server, Anthropic, OpenAI, Gemini and OpenAI-compatible providers, ready-made journeys, Turkish reports, full event timeline and CSV.
