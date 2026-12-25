# ai tag debugger Chrome extension: privacy policy

[Türkçe](chrome-extension-privacy.tr.md)

Last updated: 25 December 2026. Publisher: Analitik İşler, the maintainers of [ai-tag-debugger](https://github.com/analitikisler/ai-tag-debugger).

The ai tag debugger Chrome extension records the analytics and advertising tracking of a website while you browse it, and checks it. Everything it records stays in your browser. It has no account, no analytics of its own and no server of ours to send anything to.

## What it reads, and when

Only while you are recording, and only in the tab you are recording:

- **Tracking requests** the page sends to analytics and ad platforms (GA4, Google Ads, Meta, TikTok and others): their addresses and contents, and whether they succeeded, or why not (an ad blocker, or the site's own security policy).
- **The page's dataLayer** (the messages the site passes to its tags) and the **Google tag's consent state**.
- **The page's address and title**, and which tag containers ran on it.
- **The site's cookies by name.** A cookie's value is not kept, only a short one-way hash of it, so the extension can tell that a cookie changed. The one exception is the GA4 client ID in the `_ga` cookie, which every GA4 request carries as well: it is kept to check that it stays the same.

One thing it reads outside the recorded tab: the addresses of open tabs, to notice a Tag Manager preview tab (an address ending in `/gtm/debug?id=GTM-…`), so the panel can offer to connect it. Only such preview links are kept; other addresses are not.

It does not read the contents of pages you are not recording, form fields you type in, passwords, or your browsing history.

## Where it is kept

In your browser's own storage (IndexedDB and `chrome.storage`), on your computer:

- The last 20 recordings of each site.
- Your settings: language, theme, the platforms you test and the measurement plan and Tag Manager container you load for each site. The container is also kept with each recording, and is not part of the exported `capture.json`; `report.html` names its tags in the findings.
- A server container you choose to connect, below: its address and its admin token or preview link.

If you open a HAR file, the extension reads it in your browser and keeps only its page addresses and tracking requests, not its cookies, headers or answers.

Nothing is synchronised to your Google account. Removing a recording (Start over, or History), or removing the extension, deletes it.

## What leaves your browser

Nothing goes to us or to anyone else, with these exceptions, each started by you:

- **A server container you connect.** If you connect an ai tagging server, the extension reads that server's trace list with the admin token you entered, and keeps only the traces of requests your tab sent. If you connect Google's server-side GTM, it opens that container's preview with the preview link you entered or that Tag Manager opened, which sets three short-lived preview cookies (`gtm_auth`, `gtm_debug`, `gtm_preview`) on that server's domain. These cookies are removed when the recording stops. The token and link are sent only to that server.
- **A published container you ask it to read.** If you press "Read GTM-… from the site", the extension downloads the Tag Manager script the page itself loads, from the same address (Google's, or the site's own), without cookies, and again each time you start a recording of that site. It reads the script as text and never runs it. Remove the container in setup to stop this.
- **Exports.** "report.html", "capture.json", "timeline.csv" and the HAR file are files you download to your computer. Emails, phone numbers and user IDs in them are masked.
- **The site's own tracking.** The tracking requests the site sends while you browse reach its analytics and ad accounts, as on any visit. The extension does not send them or change them, unless you tick one of the options below. If you tick "Keep test hits out of the real accounts", it answers them in your browser until you stop, so they are not sent. If you tick "Show GA4 hits in DebugView", it adds two debug marks (`_dbg` and `ep.debug_mode`) to the hits that tab sends to Google Analytics. If you tick "Block the platforms you did not select", it stops those platforms' requests in that tab. If you tick "Browse with Global Privacy Control", it adds the `Sec-GPC` header to that tab's requests and sets the matching property in the site's pages, so the site and everyone it calls are told the visitor does not want their data sold or shared.

## Clearing a site's data

If you tick "Clear this site's cookies first" when you start, or choose to clear cookies when you start over, the extension deletes that site's cookies and site storage in your browser, so you can test as a first-time visitor. It does this only when you ask.

## Permissions and why

| Permission | Why |
| --- | --- |
| Site access (`http://*/*`, `https://*/*`) | To see the tracking requests and the dataLayer of the site you choose to record, whichever site that is. |
| `webRequest` | To see each tracking request the recorded tab sends, and its answer. |
| `webNavigation` | To start a new step when the recorded tab loads a page or changes route. |
| `scripting` | To read the dataLayer, the consent state (with the purposes and ad vendors allowed in an IAB banner, not its consent string) and the containers in the recorded page, and to set the Global Privacy Control property when you tick it. |
| `cookies` | To list the recorded site's cookies by name, to check consent; and to set and remove the server-side GTM preview cookies. |
| `browsingData` | To clear a site's cookies and storage, only when you ask. |
| `declarativeNetRequestWithHostAccess` | To answer the recorded tab's tracking requests in your browser instead of sending them, only when you tick "Keep test hits out of the real accounts"; to mark GA4 hits for DebugView, block the platforms you did not select, or add the Global Privacy Control header, only when you tick those options; and only until you stop. |
| `tabs` | To find the recorded tab, and a Tag Manager preview tab you open, so the panel can offer to connect it. |
| `sidePanel` | To show the extension in Chrome's side panel. |
| `storage`, `unlimitedStorage` | To keep recordings and settings in your browser. |
| `favicon` | To show a site's icon in the History list. |

## Limited use

The use of information received through these permissions complies with the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq), including its Limited Use requirements. The data is used only to show you the tracking of the site you record. It is not sold, not used for advertising, not used to decide creditworthiness, and not read by people.

## Changes and contact

Changes to this policy are made in this file, and its history is public in the repository. Questions: open an issue at [github.com/analitikisler/ai-tag-debugger/issues](https://github.com/analitikisler/ai-tag-debugger/issues).
