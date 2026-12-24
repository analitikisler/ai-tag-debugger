// Which tracking platforms a page has, read from the globals their snippets define. It runs in the page itself
// (chrome.scripting.executeScript, world MAIN) only to suggest platforms in setup; it reads, never calls anything.
// Self-contained: executeScript serializes the function, so it may not use anything outside it.
export function platformsInPage() {
  const w = window;
  const found = new Set();
  const gtm = w.google_tag_manager && typeof w.google_tag_manager === "object" ? Object.keys(w.google_tag_manager) : [];
  if (gtm.some((k) => /^G-/.test(k))) found.add("ga4");
  if (gtm.some((k) => /^(AW|DC)-/.test(k))) found.add("google_ads");
  // gtag with no registry yet: GA4 is by far the usual reason.
  if (!gtm.length && typeof w.gtag === "function") found.add("ga4");
  const has = (name) => {
    try { return w[name] !== undefined && w[name] !== null; } catch { return false; }
  };
  const map = {
    meta: ["fbq", "_fbq"], tiktok: ["ttq"], adobe: ["_satellite", "s_c_il", "AppMeasurement"], matomo: ["_paq", "Matomo", "Piwik"],
    piwik_pro: ["_ppas", "ppms"], microsoft_ads: ["uetq", "UET"], linkedin: ["_linkedin_partner_id", "lintrk"], pinterest: ["pintrk"],
    snapchat: ["snaptr"], x: ["twq"], criteo: ["criteo_q"], klaviyo: ["klaviyo", "_learnq"], clarity: ["clarity"], hotjar: ["hj", "_hjSettings"],
    reddit: ["rdt"], taboola: ["_tfa"], outbrain: ["obApi"], amazon_ads: ["amzn"], yandex_metrica: ["ym", "Ya"], amplitude: ["amplitude"], mixpanel: ["mixpanel"],
  };
  for (const [key, names] of Object.entries(map)) if (names.some(has)) found.add(key);
  // "analytics" is a common name; Segment's has a snippet version or a write key.
  try { if (w.analytics?.SNIPPET_VERSION || w.analytics?._writeKey) found.add("segment"); } catch { /* a getter that throws */ }
  return [...found];
}

/** The addresses of the page's Tag Manager scripts, so the panel can offer to read the published container. */
export function containerScriptsInPage() {
  return [...document.querySelectorAll('script[src*="gtm.js"]')].map((s) => s.src).filter(Boolean).slice(0, 20);
}
