// The IAB's Transparency and Consent Framework: what the visitor allowed, as the consent platform tells ad tags through
// window.__tcfapi. Only the purposes and the vendors read here are kept, never the consent string.

/** The framework's IDs of the ad platforms read here (from the vendors' entries in Prebid.js 11.39, December 2026). */
export const TCF_VENDORS = { google_ads: 755, criteo: 91, taboola: 42, outbrain: 164, amazon_ads: 793 };
export const TCF_PURPOSES = 11;

/**
 * Runs in the page. { t, applies, purposes: [allowed], vendors: { <id>: allowed } }, or null when there is no TCF or it
 * does not answer in time. Self-contained; it leaves no listener behind.
 */
export function tcfInPage() {
  const api = window.__tcfapi;
  if (typeof api !== "function") return null;
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), 1000);
    const done = (v) => { clearTimeout(timer); resolve(v); };
    try {
      // getTCData is deprecated; addEventListener answers at once with the state as it is.
      api("addEventListener", 2, (d, ok) => {
        try {
          if (d?.listenerId !== undefined && d.listenerId !== null) api("removeEventListener", 2, () => {}, d.listenerId);
          if (!ok || !d || typeof d.gdprApplies !== "boolean") return done(null);
          const on = (o) => Object.keys(o ?? {}).filter((k) => o[k] === true).map(Number);
          const consents = d.vendor?.consents ?? {};
          const interests = d.vendor?.legitimateInterests ?? {};
          const vendors = {};
          for (const id of [755, 91, 42, 164, 793]) vendors[id] = consents[id] === true || interests[id] === true;
          done({ t: Date.now(), applies: d.gdprApplies, purposes: on(d.purpose?.consents), vendors });
        } catch { done(null); }
      });
    } catch { done(null); }
  });
}

/** Adds a reading to a run's log: { step, until, applies, purposes, vendors }, one entry per state, until its last reading. */
export function noteTcf(log, state, step) {
  if (!state || typeof state !== "object" || typeof state.applies !== "boolean" || log.length >= 200) return;
  const entry = { applies: state.applies, purposes: (Array.isArray(state.purposes) ? state.purposes : []).filter(Number.isInteger).slice(0, 30), vendors: Object.fromEntries(Object.values(TCF_VENDORS).map((id) => [id, state.vendors?.[id] === true])) };
  const last = log.at(-1);
  const same = last && JSON.stringify([last.applies, last.purposes, last.vendors]) === JSON.stringify([entry.applies, entry.purposes, entry.vendors]);
  if (same) last.until = state.t;
  else log.push({ step, until: state.t, ...entry });
}

/**
 * Whether the visitor had refused at the time of a hit, by `refused(state)`. A reading only speaks for the time before
 * it, back to the one before, and only when that one said the same: the visitor can answer the banner in between.
 */
export function refusedAt(log, t, refused) {
  const i = log.findIndex((s) => s.until >= t);
  return i >= 0 && refused(log[i]) && (i === 0 || refused(log[i - 1])) ? log[i] : null;
}
