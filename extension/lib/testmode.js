// Test mode: the recorded tab's tracking requests are answered in the browser, so a test order never reaches the
// site's real accounts, as the CLI does by default. Chrome only lets an extension do this with declarative rules, so
// the endpoints isCollectionEndpoint() (src/parsers.js) knows are written here again as patterns; test/testmode.test.js
// holds the two together.
//
// The rules redirect to an empty data: address instead of blocking: when its hit is blocked, Google's tag sends it
// again to www.google.com, which would record every event twice (seen with the real gtag.js, December 2026).

const at = (host, path) => `^https?://${host}(:\\d+)?${path}`;
const SUB = "([^/?#]+\\.)?";
const ANY = "[^/?#]+";
const PATH = "/([^?#]*/)?";
const END = "/?([?#]|$)";

/** RE2 patterns, matched against the whole address. */
export const COLLECTION_PATTERNS = [
  // Google: hits, consent and tag pings on any host (a server container's own domain included), then Google Ads.
  at(ANY, `${PATH}(g|ccm|ccm/s|g/s)/collect([?#]|$)`),
  at(ANY, `/[^?#]*g/c\\?([^#]*&)?tid=G-[A-Z0-9]+(&|#|$)`),
  at("www\\.googleadservices\\.com", "/pagead/conversion/"),
  at(ANY, `${PATH}as/p/c/\\d+/?\\?([^#]*&)?cv=`),
  // One host each: Chrome refuses a pattern that compiles to over 2 KB.
  ...["doubleclick\\.net", "googleadservices\\.com", "google\\.[a-z.]+"].map((host) => at(SUB + host, "/pagead/(viewthroughconversion|1p-user-list|landing)/")),
  at(`${SUB}google\\.[a-z.]+`, "/pagead/1p-conversion/"),
  at(`${SUB}google\\.[a-z.]+`, "/(rmkt/collect/|measurement/conversion|ads/ga-audiences)"),
  at(`${SUB}merchant-center-analytics\\.goog`, "/mc/collect"),
  at("td\\.doubleclick\\.net", "/td/"),
  at(`${SUB}facebook\\.com`, `/(tr${END}|privacy_sandbox/pixel/)`),
  at("analytics\\.tiktok\\.com", "/api/v2/pixel"),
  at("(analytics\\.twitter\\.com|t\\.co)", "/(1/)?i/adsct"),
  at("ct\\.pinterest\\.com", "/(v3|user)"),
  at("tr\\.snapchat\\.com", "/"),
  at("a\\.klaviyo\\.com", `/client/events${END}`),
  at("px\\.ads\\.linkedin\\.com", "/(collect|wa)"),
  at("bat\\.bing\\.com", "/action/"),
  at(`${SUB}criteo\\.(com|net)`, `/(m/)?event${END}`),
  at(ANY, "/b/ss/[^/?#]+/[^/?#]+/"),
  at(ANY, `${PATH}(matomo|piwik|ppms)\\.php([?#]|$)`),
  at(`${SUB}clarity\\.ms`, `/collect${END}`),
  at(`${SUB}hotjar\\.(com|io)`, "/api/v\\d+/client/sites/\\d+/[a-z-]+"),
  at("alb\\.reddit\\.com", "/rp\\.gif\\?([^#]*&)?event="),
  at("trc(-events)?\\.taboola\\.com", "/[^/?#]+/log/3/unip/?\\?([^#]*&)?en="),
  at("(s|aax-(eu|fe))\\.amazon-adsystem\\.com", "/(s/)?iu3/?\\?([^#]*&)?event="),
  at("tk\\.amazon-adsystem\\.com", "/envelope"),
  at("tr\\.outbrain\\.com", "/unifiedpixel/?\\?([^#]*&)?name="),
  ...["api\\.segment\\.io", `${ANY}\\.segmentapis\\.com`].map((host) => at(host, `/v1/(track|page|identify|group|screen|alias|batch|[tpigsab])${END}`)),
  at("api2?\\.(eu\\.)?amplitude\\.com", `/(2/httpapi|httpapi|batch)${END}`),
  at("api(-js|-eu|-in)?\\.mixpanel\\.com", `/(track|engage|groups|record)${END}`),
  at(`mc\\.(yandex\\.[a-z.]+|webvisor\\.(org|com))`, "/(watch|webvisor|clmap)/"),
];

const EMPTY = "data:text/plain,";
const PIXEL = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
// Everything but the page itself: a tag can send its hit as a beacon, a fetch, a script or an iframe.
const OTHER_TYPES = ["ping", "xmlhttprequest", "script", "sub_frame", "object", "media", "font", "stylesheet", "other"];

/** Whether a redirect is one of these rules' answers. */
export const isLocalAnswer = (url) => url === EMPTY || url === PIXEL;

/** GA4 hits sent straight to Google. A server container's are not here: it can pass them on to the ad platforms. */
export const GA4_PATTERN = at(`${SUB}(google-analytics\\.com|analytics\\.google\\.com)`, `${PATH}g/collect([?#]|$)`);

/** The rules for one tab, numbered from firstId. ga4: let GA4's own hits through. */
export function rulesFor(tabId, firstId = 1, { ga4 = false } = {}) {
  const answers = [[["image"], PIXEL], [OTHER_TYPES, EMPTY]];
  const rules = COLLECTION_PATTERNS.flatMap((regexFilter, i) => answers.map(([resourceTypes, url], j) => ({
    id: firstId + i * answers.length + j, priority: 1,
    action: { type: "redirect", redirect: { url } },
    condition: { tabIds: [tabId], regexFilter, isUrlFilterCaseSensitive: false, resourceTypes },
  })));
  if (ga4) rules.push({ id: firstId + rules.length, priority: 2, action: { type: "allow" }, condition: { tabIds: [tabId], regexFilter: GA4_PATTERN, isUrlFilterCaseSensitive: false, resourceTypes: ["image", ...OTHER_TYPES] } });
  return rules;
}
