const tracking =
  /^(?:utm_.+|fbclid|gclid|dclid|gbraid|wbraid|msclkid|gad_source|gadid|gad_campaignid|campaign_id|ad_id|mc_cid|mc_eid|mkt_tok|igshid|igsh|_ga|_gl|_bhlid|srsltid|_set_bev_on_new_domain|dema_id|tracking_source|referrer|referer|ref_src|ref_url|via|aff|affiliate|brid|_hsenc|_hsmi|hsctatracking|li_fat_id|trk|trkcampaign|ttclid|twclid|yclid|ysclid|epik|rdt_cid|sccid|irclickid|s_kwcid|ef_id|cmpid|sc_campaign|oly_anon_id|oly_enc_id|vero_id|vero_conv|ck_subscriber_id|wickedid|zanpid|gc_id|h_ad_id|_kx|__s|_branch_match_id|_branch_referrer)$/i;
export function isTrackingParameter(url, key) {
  if (tracking.test(key)) return true;
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  // Git hosts may use ref to select a branch.
  if (key.toLowerCase() === "ref")
    return !/(^|\.)(?:github\.com|gitlab\.com|bitbucket\.org)$/.test(host);
  if (/^(?:source|from)$/i.test(key))
    return /^(?:cpc[-_]|ig$|instagram$|facebook$|linkedin$|twitter$|newsletter$|(?:https?:\/\/)?(?:www\.)?(?:a1\.gallery|minimal\.gallery|maxibestof\.one|browsingmode\.com))/i.test(
      url.searchParams.get(key) ?? "",
    );
  if (/^(?:youtube\.com|youtu\.be)$/.test(host))
    return /^(?:si|feature)$/i.test(key);
  if (/^(?:x\.com|twitter\.com)$/.test(host)) return /^(?:s|t)$/i.test(key);
  return false;
}
