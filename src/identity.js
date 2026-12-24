import { campaignParamsIn } from "./campaign.js";

/**
 * What a step's analytics and ad cookies say, without keeping their values: the GA4 client id from _ga
 * (the cid GA4 hits carry anyway), whether _gcl_aw and _fbc hold the click ids the landing page was opened
 * with ("landing") or other ones ("other"), and whether _gcl_au and _fbp exist. Null when none of them do.
 */
export function identityOf(cookies, landingUrl) {
  const value = (name) => cookies.find((c) => c.name === name)?.value ?? "";
  const sent = landingUrl ? campaignParamsIn(landingUrl) : {};
  const out = {};
  const ga = /^GA\d\.\d+\.(\d+\.\d+)$/.exec(value("_ga"));
  if (ga) out.ga_client_id = ga[1];
  // _gcl_aw is GCL.<time>.<gclid>; _fbc is fb.<n>.<time>.<fbclid>.
  const aw = /^GCL\.\d+\.(.+)$/.exec(value("_gcl_aw"));
  if (aw) out.gcl_aw = aw[1] === sent.gclid ? "landing" : "other";
  const fbc = /^fb\.\d+\.\d+\.(.+)$/.exec(value("_fbc"));
  if (fbc) out.fbc = fbc[1] === sent.fbclid ? "landing" : "other";
  if (value("_gcl_au")) out.gcl_au = true;
  if (value("_fbp")) out.fbp = true;
  return Object.keys(out).length ? out : null;
}
