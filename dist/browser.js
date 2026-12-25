var __require = /* @__PURE__ */ ((x) => typeof require !== "undefined" ? require : typeof Proxy !== "undefined" ? new Proxy(x, {
  get: (a, b) => (typeof require !== "undefined" ? require : a)[b]
}) : x)(function(x) {
  if (typeof require !== "undefined")
    return require.apply(this, arguments);
  throw Error('Dynamic require of "' + x + '" is not supported');
});

// src/attribution.ts
var CAMPAIGNS = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"];
var REFS = ["ref", "via"];
var CLICK_IDS = ["gclid", "fbclid", "msclkid"];
var TRACKING = [...REFS, ...CAMPAIGNS, ...CLICK_IDS];
var LABEL = /^[a-z0-9._-]+$/u;
function campaignLabel(value) {
  if (typeof value !== "string")
    return;
  const label = value.trim().toLowerCase();
  return label.length > 0 && LABEL.test(label) ? label.slice(0, 60) : undefined;
}
function refLabel(value) {
  const label = typeof value === "string" ? value.trim().toLowerCase() : "";
  return /^[a-z0-9._-]{1,40}$/u.test(label) ? label : undefined;
}
function refOf(search) {
  const params = new URLSearchParams(search);
  return refLabel(params.get("ref")) ?? refLabel(params.get("via"));
}
function referrerSite(value) {
  if (typeof value !== "string" || value === "")
    return "";
  try {
    const url = new URL(value);
    if (url.protocol === "http:" || url.protocol === "https:")
      return `${url.origin}/`;
  } catch {}
  return "";
}
function referrerHost(value) {
  const site = referrerSite(value);
  return site === "" ? "" : new URL(site).hostname.replace(/^www\./u, "");
}
var AI = /(^|\.)(chatgpt\.com|openai\.com|perplexity\.ai|claude\.ai|anthropic\.com|gemini\.google\.com|copilot\.microsoft\.com|you\.com|phind\.com|poe\.com|meta\.ai|grok\.com|deepseek\.com|chat\.deepseek\.com|mistral\.ai|chat\.mistral\.ai|kagi\.com)$/u;
var SEARCH = /(^|\.)(google\.[a-z.]+|bing\.com|duckduckgo\.com|yahoo\.[a-z.]+|baidu\.com|yandex\.[a-z.]+|ecosia\.org|search\.brave\.com|startpage\.com|naver\.com|qwant\.com)$/u;
var SOCIAL = /(^|\.)(x\.com|t\.co|twitter\.com|facebook\.com|instagram\.com|tiktok\.com|youtube\.com|youtu\.be|linkedin\.com|lnkd\.in|threads\.(net|com)|pinterest\.[a-z.]+|discord\.com|bsky\.app|mastodon\.social)$/u;
var COMMUNITY = /(^|\.)(news\.ycombinator\.com|reddit\.com|producthunt\.com|forums\.macrumors\.com|lobste\.rs|indiehackers\.com)$/u;
var AI_NAMES = /^(chatgpt|openai|perplexity|claude|anthropic|gemini|copilot|grok|deepseek|mistral|meta\.?ai|you\.com|phind|poe)(\.|$)/u;
var SOCIAL_NAMES = /^(x|twitter|facebook|instagram|tiktok|youtube|linkedin|threads|pinterest|discord|bluesky|mastodon)(\.|$)/u;
var COMMUNITY_NAMES = /^(reddit|hackernews|hn|producthunt|macrumors|lobsters|indiehackers)(\.|$)/u;
var PAID_MEDIUM = /^(cpc|ppc|paid|paidsocial|paid_social|display|ads?)$/u;
var REF_CHANNELS = {
  hn: "community",
  producthunt: "community",
  macrumors: "community",
  obsidian: "community",
  cursor: "community",
  ih: "community",
  kvr: "community",
  gearspace: "community",
  lines: "community",
  lobsters: "community",
  console: "email",
  newsletter: "email",
  dir: "referral"
};
function refChannel(ref, extra) {
  if (/^r-./u.test(ref))
    return "community";
  const venues = { ...REF_CHANNELS, ...extra };
  for (const [venue, channel] of Object.entries(venues))
    if (ref === venue || ref.startsWith(`${venue}-`))
      return channel;
  return;
}
function channelOf(referrer, search, options = {}) {
  const params = new URLSearchParams(search);
  const label = campaignLabel(params.get("utm_source")) ?? "";
  const ref = refOf(search) ?? "";
  const medium = (params.get("utm_medium") ?? "").toLowerCase();
  let host = referrerHost(referrer);
  const own = options.ownHosts ?? [];
  if (own.some((name) => host === name || host.endsWith(`.${name}`)))
    host = "";
  const source = label || ref || host;
  if (PAID_MEDIUM.test(medium) || params.has("gclid") || params.has("msclkid"))
    return { channel: "paid", source };
  const tagged = ref ? refChannel(ref, options.refChannels) : undefined;
  if (tagged)
    return { channel: tagged, source };
  if (AI.test(host) || AI_NAMES.test(label))
    return { channel: "ai", source };
  if (SEARCH.test(host))
    return { channel: "search", source };
  if (COMMUNITY.test(host) || COMMUNITY_NAMES.test(label))
    return { channel: "community", source };
  if (SOCIAL.test(host) || SOCIAL_NAMES.test(label))
    return { channel: "social", source };
  if (ref || label)
    return { channel: "campaign", source };
  if (host)
    return { channel: "referral", source };
  return { channel: "direct", source: "" };
}
function withoutTracking(href) {
  let url;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  let changed = false;
  for (const name of TRACKING) {
    if (url.searchParams.has(name)) {
      url.searchParams.delete(name);
      changed = true;
    }
  }
  return changed ? url.pathname.replace(/^\/{2,}/u, "/") + url.search + url.hash : null;
}
function carryRef(href, ref, here, skipPrefixes = ["/downloads/"]) {
  if (ref === undefined || refLabel(ref) !== ref)
    return null;
  let url;
  let from;
  try {
    url = new URL(href, here);
    from = new URL(here);
  } catch {
    return null;
  }
  if (url.origin !== from.origin)
    return null;
  if (skipPrefixes.some((prefix) => url.pathname.startsWith(prefix)))
    return null;
  if (url.searchParams.has("ref") || url.searchParams.has("via"))
    return null;
  if (url.pathname === from.pathname && url.search === from.search && url.hash)
    return null;
  url.searchParams.set("ref", ref);
  return url.href;
}
function afterFirstPageview(then) {
  let done = false;
  return (event) => {
    if (done || event !== "$pageview")
      return;
    done = true;
    then();
  };
}
function arrivalOf(path, search, referrer, contentParams = [], routes = []) {
  const input = new URLSearchParams(search);
  const kept = new URLSearchParams;
  for (const name of CAMPAIGNS) {
    const value = campaignLabel(input.get(name));
    if (value !== undefined)
      kept.set(name, value);
  }
  for (const name of REFS) {
    const value = refLabel(input.get(name));
    if (value !== undefined)
      kept.set(name, value);
  }
  for (const name of ["gclid", "msclkid"])
    if (input.has(name))
      kept.set(name, "");
  const fbclid = input.get("fbclid");
  const content = {};
  for (const name of contentParams) {
    const value = campaignLabel(input.get(name));
    if (value !== undefined)
      content[name] = value;
  }
  return {
    path: routePattern(path.split(/[?#]/u, 1)[0] || "/", routes),
    search: kept.toString(),
    referrer: referrerSite(referrer),
    ...fbclid !== null && /^[\w-]{1,400}$/u.test(fbclid) ? { fbclid } : {},
    content
  };
}
var ARRIVAL_GLOBAL = "__hranessArrival";
var ARRIVAL_SCRIPT = `window.${ARRIVAL_GLOBAL}=window.${ARRIVAL_GLOBAL}||{path:location.pathname,search:location.search,referrer:document.referrer};`;
function parseArrivalSnapshot(value) {
  if (typeof value !== "object" || value === null)
    return;
  const { path, search, referrer } = value;
  if (typeof path !== "string" || !path.startsWith("/") || path.length > 2048)
    return;
  if (typeof search !== "string" || search !== "" && !search.startsWith("?") || search.length > 4096)
    return;
  if (typeof referrer !== "string" || referrer.length > 4096)
    return;
  return { path, search, referrer };
}
function snapshotArrival() {
  const scope = globalThis;
  const held = parseArrivalSnapshot(scope[ARRIVAL_GLOBAL]);
  if (held !== undefined)
    return held;
  if (typeof location === "undefined" || typeof document === "undefined")
    return;
  let made;
  try {
    made = { path: location.pathname, search: location.search, referrer: document.referrer };
  } catch {
    return;
  }
  const parsed = parseArrivalSnapshot(made);
  if (parsed === undefined)
    return;
  try {
    scope[ARRIVAL_GLOBAL] = parsed;
  } catch {}
  return parsed;
}
function clickKind(search, fbclid) {
  const params = new URLSearchParams(search);
  if (params.has("gclid"))
    return "gclid";
  if (fbclid !== undefined || params.has("fbclid"))
    return "fbclid";
  if (params.has("msclkid"))
    return "msclkid";
  return "none";
}
var day = (now) => now.toISOString().slice(0, 10);
function mondayOf(now) {
  const at = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  at.setUTCDate(at.getUTCDate() - (at.getUTCDay() + 6) % 7);
  return day(at);
}
function remember(before, now, arrival, context = {}) {
  const ref = refOf(arrival.search);
  if (before === undefined) {
    const params = new URLSearchParams(arrival.search);
    const { channel, source } = channelOf(arrival.referrer, arrival.search, context.channel);
    const host = referrerHost(arrival.referrer);
    return {
      channel,
      source,
      medium: campaignLabel(params.get("utm_medium")),
      campaign: campaignLabel(params.get("utm_campaign")),
      content: campaignLabel(params.get("utm_content")),
      landing: arrival.path,
      landingKind: context.landingKind,
      referrerHost: host === "" ? undefined : host,
      clickKind: clickKind(arrival.search, arrival.fbclid),
      week: mondayOf(now),
      surface: context.surface,
      ref,
      lastRef: ref,
      labels: { ...arrival.content },
      days: 1,
      last: day(now)
    };
  }
  const refs = ref === undefined ? {} : { ref: refLabel(before.ref) ?? ref, lastRef: ref };
  if (before.last === day(now))
    return { ...before, ...refs };
  return { ...before, ...refs, days: before.days + 1, last: day(now) };
}
function parseFirstTouch(value) {
  if (typeof value !== "object" || value === null)
    return;
  const record = value;
  const channels = ["ai", "community", "search", "social", "paid", "email", "referral", "direct", "campaign"];
  const channel = channels.find((name) => name === record.channel);
  const days = record.days;
  if (channel === undefined || typeof record.landing !== "string" || typeof record.week !== "string" || typeof record.last !== "string" || typeof days !== "number" || !Number.isSafeInteger(days) || days < 1)
    return;
  const kinds = ["gclid", "fbclid", "msclkid", "none"];
  const labels = {};
  if (typeof record.labels === "object" && record.labels !== null) {
    for (const [key, label] of Object.entries(record.labels)) {
      const safe = campaignLabel(label);
      if (/^[a-z][a-z0-9_]{0,30}$/u.test(key) && safe !== undefined)
        labels[key] = safe;
    }
  }
  const host = typeof record.referrerHost === "string" && /^[a-z0-9.-]{1,253}$/u.test(record.referrerHost) ? record.referrerHost : undefined;
  return {
    channel,
    source: campaignLabel(record.source) ?? referrerHostLabel(record.source),
    medium: campaignLabel(record.medium),
    campaign: campaignLabel(record.campaign),
    content: campaignLabel(record.content),
    landing: record.landing.slice(0, 200),
    landingKind: campaignLabel(record.landingKind),
    referrerHost: host,
    clickKind: kinds.find((kind) => kind === record.clickKind) ?? "none",
    week: /^\d{4}-\d{2}-\d{2}$/u.test(record.week) ? record.week : "",
    surface: campaignLabel(record.surface),
    ref: refLabel(record.ref),
    lastRef: refLabel(record.lastRef),
    labels,
    days,
    last: record.last.slice(0, 10)
  };
}
var referrerHostLabel = (value) => typeof value === "string" && /^[a-z0-9.-]{1,253}$/u.test(value) ? value : "";
function firstTouchProps(touch) {
  const props = {
    first_channel: touch.channel,
    first_source: touch.source === "" ? undefined : touch.source.slice(0, 60),
    first_medium: touch.medium,
    first_campaign: touch.campaign,
    first_content: touch.content,
    first_ref: refLabel(touch.ref),
    last_ref: refLabel(touch.lastRef),
    first_landing: touch.landing,
    first_landing_kind: touch.landingKind,
    first_referrer_host: touch.referrerHost,
    first_click_kind: touch.clickKind,
    first_week: touch.week,
    first_surface: touch.surface,
    active_days: touch.days,
    returning: touch.days > 1
  };
  for (const [name, value] of Object.entries(touch.labels ?? {}))
    props[`first_${name}`] = value;
  return props;
}
function arrivalProps(arrival, options = {}) {
  const params = new URLSearchParams(arrival.search);
  const props = { channel: channelOf(arrival.referrer, arrival.search, options).channel, ref: refOf(arrival.search) };
  for (const name of CAMPAIGNS)
    props[name] = params.get(name) ?? undefined;
  for (const [name, value] of Object.entries(arrival.content))
    props[name] = value;
  return props;
}
function matchRoute(path, patterns) {
  const segments = path.split("/").filter(Boolean);
  for (const pattern of patterns) {
    const parts = pattern.split("/").filter(Boolean);
    let matched = true;
    for (let index = 0;index < parts.length; index += 1) {
      const part = parts[index] ?? "";
      if (part === "*")
        return pattern;
      const segment = segments[index];
      if (segment === undefined) {
        matched = false;
        break;
      }
      if (part.includes(":")) {
        const [prefix = ""] = part.split(":", 1);
        if (!segment.startsWith(prefix)) {
          matched = false;
          break;
        }
        continue;
      }
      if (part !== segment) {
        matched = false;
        break;
      }
    }
    if (matched && parts.length === segments.length)
      return pattern;
  }
  return;
}
function routePattern(path, patterns) {
  return matchRoute(path, patterns) ?? path;
}
function cleanUrl(value, routes = []) {
  const cut = value.indexOf("#");
  const whole = cut < 0 ? value : value.slice(0, cut);
  const at = whole.indexOf("?");
  let base = at < 0 ? whole : whole.slice(0, at);
  if (routes.length > 0) {
    const match = /^(https?:\/\/[^/]+)?(\/[^?]*)?$/u.exec(base);
    if (match)
      base = (match[1] ?? "") + routePattern(match[2] ?? "/", routes);
  }
  if (at < 0)
    return base;
  const input = new URLSearchParams(whole.slice(at + 1));
  const kept = new URLSearchParams;
  for (const name of CAMPAIGNS) {
    const label = campaignLabel(input.get(name));
    if (label !== undefined)
      kept.set(name, label);
  }
  for (const name of REFS) {
    const label = refLabel(input.get(name));
    if (label !== undefined)
      kept.set(name, label);
  }
  const search = kept.toString();
  return base + (search ? `?${search}` : "");
}
function cleanText(value, routes = []) {
  return value.replace(/\b(data|blob):[^\s"')]+/giu, "$1:").replace(/https?:\/\/[^\s"')]+/giu, (url) => cleanUrl(url, routes));
}
var LINKISH = /url|referrer|href|pathname/iu;
var CAMPAIGN_FIELD = /^(?:\$(?:initial_|session_entry_)?)?utm_(source|medium|campaign|term|content)$/iu;
var REF_FIELD = /^(?:(?:\$(?:initial_|session_entry_)?)?(?:ref|via)|(?:first|last)_ref)$/iu;
var CLICK_FIELD = /^(?:\$(?:initial_|session_entry_)?)?(gclid|gclsrc|dclid|fbclid|msclkid|twclid|ttclid|li_fat_id|igshid|wbraid|gbraid|gad_source|mc_cid|mc_eid)$/iu;
var SEARCH_KEYWORD_FIELD = /^(?:\$(?:initial_|session_entry_)?)?ph_keyword$/iu;
var EMAIL = /[^\s@<>()"',;:]{1,64}@[^\s@<>()"',;:]{1,255}\.[a-z]{2,}/giu;
var plain = (value) => typeof value === "object" && value !== null && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
function cleanChain(chain, routes) {
  return cleanText(chain.replace(/((?:attr__)?href=")([^"]*)"/gu, (_whole, name, href) => `${name}${cleanUrl(href, routes)}"`), routes).replace(EMAIL, "[email]");
}
function cleanValue(key, value, options, depth) {
  if (CLICK_FIELD.test(key) || SEARCH_KEYWORD_FIELD.test(key))
    return;
  if (key === "first_source" || CAMPAIGN_FIELD.test(key))
    return campaignLabel(value);
  if (REF_FIELD.test(key))
    return refLabel(value);
  const routes = options.routes ?? [];
  if (typeof value === "string") {
    if (/referrer_host$/iu.test(key))
      return /^[a-z0-9.-]{1,253}$/u.test(value) ? value : referrerHost(value) || undefined;
    if (/referrer/iu.test(key))
      return value === "$direct" ? value : referrerSite(value);
    if (key === "$elements_chain")
      return cleanChain(value, routes);
    const text = LINKISH.test(key) && !/\s/u.test(value) ? key.toLowerCase().includes("pathname") ? routePattern(value, routes) : cleanText(cleanUrl(value, routes), routes) : cleanText(value, routes);
    return text.replace(EMAIL, "[email]");
  }
  if (depth > 8)
    return;
  if (Array.isArray(value))
    return value.map((item) => cleanValue(key, item, options, depth + 1));
  return plain(value) ? cleanBag(value, options, depth + 1, false) : value;
}
function cleanKey(key, routes) {
  if (/^[\w$.:-]*$/u.test(key))
    return key;
  const text = /^(?:https?:\/\/|\/)\S*$/iu.test(key) ? cleanUrl(key, routes) : cleanText(key, routes);
  return text.replace(EMAIL, "[email]");
}
function mergeValues(first, second) {
  if (Array.isArray(first) && Array.isArray(second))
    return [...first, ...second];
  if (plain(first) && plain(second)) {
    const out = { ...first };
    for (const [key, value] of Object.entries(second))
      out[key] = Object.hasOwn(out, key) ? mergeValues(out[key], value) : value;
    return out;
  }
  return first;
}
function cleanBag(props, options, depth, top) {
  const out = {};
  const allow = options.allowProps === undefined ? undefined : new Set(options.allowProps);
  for (const [raw, value] of Object.entries(props)) {
    if (top && allow !== undefined && !raw.startsWith("$") && !allow.has(raw))
      continue;
    const key = cleanKey(raw, options.routes ?? []);
    const cleaned = cleanValue(key, value, options, depth);
    if (cleaned === undefined)
      continue;
    out[key] = Object.hasOwn(out, key) ? mergeValues(out[key], cleaned) : cleaned;
  }
  return out;
}
function cleanEvent(event, options = {}) {
  const { properties, ...rest } = event;
  const fields = cleanBag(rest, options.routes === undefined ? {} : { routes: options.routes }, 0, false);
  return { ...fields, properties: cleanBag(properties ?? {}, options, 0, true) };
}
function cleanProps(props, options = {}) {
  return cleanBag(props, options, 0, true);
}

// src/browser-config.ts
var ENGLISH = {
  allBody: "May we count your visit with a cookie, record how pages are used (never what you type) and measure our ads?",
  adsBody: "May we record how pages are used (never what you type) and measure our ads?",
  allow: "Yes",
  decline: "No",
  privacy: "Privacy",
  on: "Analytics is on for this browser.",
  off: "Analytics is off for this browser. Visits are still counted without cookies.",
  adsOff: "Ads measurement and recordings are off for this browser."
};
var DEFAULT_PRIVATE_SELECTOR = "[data-private], .ph-no-capture";
function capabilities(policy, preset, privatePath) {
  if (preset === "traffic")
    return { autocapture: false, heatmaps: false, replay: false, vitalsAttribution: false };
  const publicPage = preset !== "app" && !privatePath;
  return {
    autocapture: policy.autocapture,
    heatmaps: policy.autocapture && publicPage,
    replay: policy.replay && publicPage,
    vitalsAttribution: policy.autocapture && publicPage
  };
}
function posthogOptions(input) {
  const { config, policy, caps } = input;
  const cookieless = policy.analytics === "cookieless";
  const privateSelector = config.privateSelector ?? DEFAULT_PRIVATE_SELECTOR;
  const rate = config.replaySampleRate;
  const sampleRate = typeof rate === "number" && Number.isFinite(rate) ? Math.min(1, Math.max(0, rate)) : undefined;
  const app = config.preset === "app";
  const trafficOnly = config.preset === "traffic";
  return {
    api_host: config.apiHost ?? "/ph",
    ui_host: config.uiHost ?? "https://us.posthog.com",
    defaults: "2025-05-24",
    disable_external_dependency_loading: true,
    ...cookieless ? { cookieless_mode: "always" } : {},
    person_profiles: "identified_only",
    save_referrer: false,
    save_campaign_params: false,
    custom_campaign_params: ["ref", "via"],
    persistence: "memory",
    disable_persistence: true,
    ...input.distinctId === undefined ? {} : { bootstrap: { distinctID: input.distinctId, isIdentifiedID: input.identified, ...input.sessionId === undefined ? {} : { sessionID: input.sessionId } } },
    autocapture: caps.autocapture ? app ? { element_allowlist: ["button", "a"], css_selector_allowlist: ["[data-ph]"] } : true : false,
    mask_all_text: app,
    mask_all_element_attributes: app,
    rageclick: caps.heatmaps,
    capture_dead_clicks: caps.heatmaps,
    capture_heatmaps: caps.heatmaps,
    capture_pageview: trafficOnly ? true : "history_change",
    capture_pageleave: !trafficOnly,
    capture_exceptions: !trafficOnly,
    capture_performance: trafficOnly ? false : { web_vitals: true, network_timing: false, web_vitals_attribution: caps.vitalsAttribution },
    disable_session_recording: !caps.replay,
    session_recording: {
      maskAllInputs: true,
      maskTextSelector: `${privateSelector}, input, textarea`,
      blockSelector: privateSelector,
      recordCrossOriginIframes: false,
      recordHeaders: false,
      recordBody: false,
      ...sampleRate === undefined ? {} : { sampleRate }
    },
    disable_surveys: true,
    advanced_disable_feature_flags: true,
    advanced_disable_flags: !caps.replay
  };
}
var ID_MAX_AGE_SECONDS = 396 * 86400;
var UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;
var visitId = (value) => typeof value === "string" && UUID.test(value) ? value.toLowerCase() : undefined;
function accountId(value) {
  return typeof value === "string" && /^[A-Za-z0-9_:.-]{8,128}$/u.test(value) && !value.includes("@") ? value : undefined;
}
var moment = (value) => typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : undefined;
function formatChoices(choices) {
  const parts = [];
  if (choices.analytics !== undefined)
    parts.push(`a=${choices.analytics}`);
  if (choices.ads !== undefined)
    parts.push(`d=${choices.ads}`);
  const at = moment(choices.at);
  if (parts.length > 0 && at !== undefined)
    parts.push(`t=${String(at)}`);
  return parts.join("&");
}
function parseChoices(value) {
  if (typeof value !== "string")
    return {};
  const params = new URLSearchParams(value);
  const choice = (raw) => raw === "yes" || raw === "no" ? raw : undefined;
  const t = params.get("t");
  const at = t !== null && /^\d{1,16}$/u.test(t) ? moment(Number(t)) : undefined;
  return { analytics: choice(params.get("a")), ads: choice(params.get("d")), ...at === undefined ? {} : { at } };
}
function mergeChoices(...all) {
  const pick = (category) => {
    let best;
    let bestAt = -1;
    for (const item of all) {
      const value = item[category];
      if (value === undefined)
        continue;
      const at2 = moment(item.at) ?? 0;
      if (at2 > bestAt || at2 === bestAt && value === "no") {
        best = value;
        bestAt = at2;
      }
    }
    return best;
  };
  const at = Math.max(0, ...all.map((item) => moment(item.at) ?? 0));
  return { analytics: pick("analytics"), ads: pick("ads"), ...at > 0 ? { at } : {} };
}
function sessionFor(value, now) {
  if (typeof value !== "object" || value === null)
    return;
  const record = value;
  const id = visitId(record.id);
  const started = record.started;
  const last = record.last;
  if (id === undefined || typeof started !== "number" || typeof last !== "number")
    return;
  if (!Number.isSafeInteger(started) || !Number.isSafeInteger(last) || started < 0 || last < started)
    return;
  if (now < last || now - last >= 30 * 60000 || now - started >= 24 * 3600000)
    return;
  return { id, started, last };
}
function linkChoice(search) {
  const params = new URLSearchParams(search);
  const analytics = params.get("analytics");
  const ads = params.get("ads");
  const out = {};
  if (analytics === "on")
    out.analytics = "yes";
  if (analytics === "off") {
    out.analytics = "no";
    out.ads = "no";
  }
  if (ads === "off")
    out.ads = "no";
  if (ads === "on")
    out.ads = "yes";
  return Object.keys(out).length > 0 ? out : undefined;
}
function fromPrivateElement(properties) {
  const chain = properties?.$elements_chain;
  return typeof chain === "string" && /data-private|ph-no-capture/u.test(chain);
}
function regionAddress(base, zone) {
  if (zone === undefined || !/^[A-Za-z0-9_+/-]{1,64}$/u.test(zone))
    return base;
  return `${base}${base.includes("?") ? "&" : "?"}tz=${encodeURIComponent(zone)}`;
}
function adsAddress(href) {
  let url;
  try {
    url = new URL(href);
  } catch {
    return href;
  }
  url.hash = "";
  for (const name of [...url.searchParams.keys()]) {
    if (name !== "fbclid" && !name.startsWith("utm_"))
      url.searchParams.delete(name);
  }
  return url.toString();
}
var PAGE_NAMES = ["$title", "title", "$page_title", "page_title", "$document_title"];
var PRIVATE_CHAIN_ATTRIBUTE = /(?:attr__(?!data-ph=)[\w:-]+|attr_id|href|text)="(?:[^"\\]|\\.)*"/gu;
var ALLOWLISTED_ELEMENT = /(?:^|;)(?:a|button)(?=[.:;]|$)|attr__data-ph=/u;
function onPrivatePath(event) {
  const name = event.event;
  if (name === "$$heatmap" || name === "$rageclick" || name === "$dead_click")
    return null;
  const properties = { ...event.properties ?? {} };
  if (name === "$autocapture") {
    const chain = properties.$elements_chain;
    if (typeof chain !== "string" || !ALLOWLISTED_ELEMENT.test(chain))
      return null;
    properties.$elements_chain = chain.replace(PRIVATE_CHAIN_ATTRIBUTE, "");
    delete properties.$el_text;
    delete properties.$elements;
    delete properties.$external_click_url;
  }
  for (const name2 of PAGE_NAMES)
    Reflect.deleteProperty(properties, name2);
  return { ...event, properties };
}

// src/browser-observability.ts
var EARLY_ERROR_LIMIT = 5;
var EMAIL2 = /[^\s@<>()"',;:]{1,64}@[^\s@<>()"',;:]{1,255}\.[a-z]{2,}/giu;
var BEARER = /\bBearer\s+[A-Za-z0-9._~+/-]+=*/giu;
var RELATIVE_PATH = /(?<=^|[\s("'])\/[^\s"')]+/gu;
function scrubExceptionText(text, routes = [], maxLength = 500) {
  const cleaned = cleanText(text, routes).replace(RELATIVE_PATH, (path) => cleanUrl(path, routes)).replace(EMAIL2, "[email]").replace(BEARER, "Bearer [redacted]").trim();
  return cleaned.length > maxLength ? `${cleaned.slice(0, maxLength - 1)}…` : cleaned;
}
var V8_PARENS = /^\s*at\s+(?:async\s+)?(.+?)\s+\((.+?):(\d+)(?::(\d+))?\)\s*$/u;
var V8_BARE = /^\s*at\s+(?:async\s+)?(.+?):(\d+)(?::(\d+))?\s*$/u;
var GECKO_WEBKIT = /^\s*(.*?)@(.+?):(\d+)(?::(\d+))?\s*$/u;
var URL_SCHEME = /^([a-z][a-z0-9.+-]+):/iu;
var APP_SCHEMES = new Set(["http", "https", "file", "blob", "app", "capacitor", "ionic", "webpack", "webpack-internal"]);
function isAppFilename(filename) {
  if (filename === undefined || filename === "" || filename === "<anonymous>")
    return false;
  const scheme = URL_SCHEME.exec(filename);
  const name = scheme?.[1]?.toLowerCase();
  return name === undefined || APP_SCHEMES.has(name);
}
function scrubFilename(raw, routes) {
  const trimmed = raw.trim();
  if (/^(?:https?:\/\/|\/)/iu.test(trimmed)) {
    return cleanUrl(trimmed, routes).replace(EMAIL2, "[email]");
  }
  if (/^[a-z][a-z0-9.+-]*:\/\//iu.test(trimmed)) {
    const stripped = trimmed.split(/[?#]/u, 1)[0] ?? "";
    return scrubExceptionText(stripped, routes, 240);
  }
  return scrubExceptionText(trimmed, routes, 240);
}
function positiveInt(raw) {
  const value = typeof raw === "number" ? raw : raw === undefined ? Number.NaN : Number(raw);
  return Number.isSafeInteger(value) && value > 0 ? value : undefined;
}
function parseStackFrames(stack, routes = [], maxFrames = 20) {
  const frames = [];
  for (const line of stack.split(`
`)) {
    if (frames.length >= maxFrames)
      break;
    let fn;
    let file;
    let lineRaw;
    let colRaw;
    const v8Parens = V8_PARENS.exec(line);
    if (v8Parens) {
      fn = v8Parens[1];
      file = v8Parens[2];
      lineRaw = v8Parens[3];
      colRaw = v8Parens[4];
    } else {
      const v8Bare = V8_BARE.exec(line);
      if (v8Bare) {
        file = v8Bare[1];
        lineRaw = v8Bare[2];
        colRaw = v8Bare[3];
      } else {
        const gecko = GECKO_WEBKIT.exec(line);
        if (gecko) {
          fn = gecko[1];
          file = gecko[2];
          lineRaw = gecko[3];
          colRaw = gecko[4];
        }
      }
    }
    if (file === undefined)
      continue;
    const filename = scrubFilename(file, routes);
    const funcName = fn !== undefined && fn.trim() !== "" && fn.trim() !== "<anonymous>" ? scrubExceptionText(fn, routes, 120) : "?";
    const lineno = positiveInt(lineRaw);
    const colno = positiveInt(colRaw);
    frames.push({
      platform: "web:javascript",
      ...filename === "" ? {} : { filename },
      function: funcName,
      ...lineno === undefined ? {} : { lineno },
      ...colno === undefined ? {} : { colno },
      in_app: isAppFilename(filename)
    });
  }
  frames.reverse();
  return frames;
}
function extractErrorParts(error) {
  if (error instanceof Error) {
    return {
      ...error.name !== "" ? { type: error.name } : {},
      ...error.message !== "" ? { message: error.message } : {},
      ...typeof error.stack === "string" && error.stack !== "" ? { stack: error.stack } : {}
    };
  }
  if (typeof error === "string")
    return { message: error };
  if (typeof error === "number" || typeof error === "boolean")
    return { message: String(error) };
  if (typeof error === "object" && error !== null) {
    const record = error;
    const type = typeof record.name === "string" && record.name !== "" ? record.name : undefined;
    const message = typeof record.message === "string" && record.message !== "" ? record.message : undefined;
    const stack = typeof record.stack === "string" && record.stack !== "" ? record.stack : undefined;
    return {
      ...type === undefined ? {} : { type },
      ...message === undefined ? {} : { message },
      ...stack === undefined ? {} : { stack }
    };
  }
  return {};
}
function buildExceptionPayload(error, options) {
  const routes = options.routes ?? [];
  const extracted = extractErrorParts(error);
  const rawType = extracted.type ?? options.fallbackType ?? "Error";
  const type = scrubExceptionText(rawType, routes, 80) || "Error";
  const rawValue = extracted.message ?? options.fallbackMessage ?? "Unknown error";
  const value = scrubExceptionText(rawValue, routes, 500) || "Unknown error";
  let frames = extracted.stack === undefined ? [] : parseStackFrames(extracted.stack, routes);
  if (frames.length === 0 && options.filename !== undefined && options.filename !== "") {
    const filename = scrubFilename(options.filename, routes);
    const lineno = positiveInt(options.lineno);
    const colno = positiveInt(options.colno);
    if (filename !== "") {
      frames = [{
        platform: "web:javascript",
        filename,
        function: "?",
        ...lineno === undefined ? {} : { lineno },
        ...colno === undefined ? {} : { colno },
        in_app: isAppFilename(filename)
      }];
    }
  }
  const entry = {
    type,
    value,
    mechanism: options.mechanism,
    ...frames.length > 0 ? { stacktrace: { type: "raw", frames } } : {}
  };
  const safeContext = {};
  if (options.context !== undefined) {
    for (const [key, item] of Object.entries(options.context)) {
      if (key.startsWith("$") || item === undefined)
        continue;
      safeContext[key] = item;
    }
  }
  const cleanedContext = {};
  if (Object.keys(safeContext).length > 0) {
    for (const [key, item] of Object.entries(cleanProps(safeContext, { routes }))) {
      cleanedContext[key] = typeof item === "string" ? item.replace(RELATIVE_PATH, (path) => cleanUrl(path, routes)).replace(BEARER, "Bearer [redacted]") : item;
    }
  }
  const cleanedUrl = options.currentUrl !== undefined && options.currentUrl !== "" ? cleanUrl(options.currentUrl, routes).replace(EMAIL2, "[email]") : undefined;
  return {
    ...cleanedContext,
    ...cleanedUrl === undefined ? {} : { $current_url: cleanedUrl },
    $exception_list: [entry],
    $exception_level: "error"
  };
}
function readAttr(target, name) {
  const direct = target[name];
  if (typeof direct === "string" && direct !== "")
    return direct;
  const getter = target.getAttribute;
  if (typeof getter === "function") {
    try {
      const value = getter.call(target, name);
      if (typeof value === "string" && value !== "")
        return value;
    } catch {
      return;
    }
  }
  return;
}
function firstPartyResourceError(target, pageHref, hosts, routes = []) {
  if (typeof target !== "object" || target === null)
    return;
  const element = target;
  const rawTag = element.tagName;
  if (typeof rawTag !== "string")
    return;
  const tagName = rawTag.toUpperCase();
  let tag;
  let rawUrl;
  if (tagName === "SCRIPT") {
    tag = "script";
    rawUrl = readAttr(element, "src");
  } else if (tagName === "LINK") {
    const rel = (readAttr(element, "rel") ?? "").toLowerCase().split(/\s+/u);
    if (!rel.includes("stylesheet") && !rel.includes("modulepreload"))
      return;
    tag = "link";
    rawUrl = readAttr(element, "href");
  } else {
    return;
  }
  if (rawUrl === undefined || rawUrl === "")
    return;
  let resolved;
  let pageUrl;
  try {
    pageUrl = new URL(pageHref);
    resolved = new URL(rawUrl, pageUrl);
  } catch {
    return;
  }
  if (resolved.protocol !== "http:" && resolved.protocol !== "https:")
    return;
  if (resolved.origin !== pageUrl.origin && !hosts.includes(resolved.hostname))
    return;
  return { tag, url: cleanUrl(resolved.href, routes).replace(EMAIL2, "[email]") };
}
var DEFAULT_ACTIVITY_KEY = "hraness-activity";
var DEFAULT_ACTIVITY_MAX_AGE_MS = 24 * 3600000;
function sanitizeActivityMeta(meta, routes) {
  if (meta === undefined)
    return;
  const raw = {};
  let count = 0;
  for (const [key, value] of Object.entries(meta)) {
    if (count >= 12)
      break;
    if (key.startsWith("$") || key.length === 0 || key.length > 60)
      continue;
    if (typeof value === "string") {
      raw[key] = value;
      count += 1;
    } else if (typeof value === "number" && Number.isFinite(value)) {
      raw[key] = value;
      count += 1;
    } else if (typeof value === "boolean") {
      raw[key] = value;
      count += 1;
    }
  }
  if (count === 0)
    return;
  const cleaned = cleanProps(raw, { routes });
  const out = {};
  for (const [key, value] of Object.entries(cleaned)) {
    if (typeof value === "string") {
      out[key] = value.replace(RELATIVE_PATH, (path) => cleanUrl(path, routes)).replace(BEARER, "Bearer [redacted]").slice(0, 120);
    } else if (typeof value === "number" && Number.isFinite(value) || typeof value === "boolean") {
      out[key] = value;
    }
  }
  return Object.keys(out).length === 0 ? undefined : out;
}
function parseActivityRecord(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return;
  const record = value;
  const activity = typeof record.activity === "string" ? record.activity.trim() : "";
  const at = record.at;
  if (activity === "" || activity.length > 80)
    return;
  if (typeof at !== "number" || !Number.isSafeInteger(at) || at <= 0)
    return;
  let meta;
  if (record.meta !== undefined) {
    if (typeof record.meta !== "object" || record.meta === null || Array.isArray(record.meta))
      return;
    const out = {};
    for (const [key, item] of Object.entries(record.meta)) {
      if (Object.keys(out).length >= 12)
        break;
      if (key.length === 0 || key.length > 60)
        continue;
      if (typeof item === "string")
        out[key] = item.slice(0, 120);
      else if (typeof item === "number" && Number.isFinite(item))
        out[key] = item;
      else if (typeof item === "boolean")
        out[key] = item;
    }
    if (Object.keys(out).length > 0)
      meta = out;
  }
  return { activity, at, ...meta === undefined ? {} : { meta } };
}
var activeBindings = new WeakMap;
function removeFromSession(storageKey) {
  try {
    if (typeof sessionStorage !== "undefined")
      sessionStorage.removeItem(storageKey);
  } catch {}
}
function detachLifecycleIfEmpty(win, doc, binding) {
  if (binding.keys.size > 0)
    return;
  activeBindings.delete(win);
  const w = win;
  w.removeEventListener?.("pagehide", binding.onPageHide);
  const d = doc;
  d?.removeEventListener?.("visibilitychange", binding.onVisibilityChange);
}
function registerActivityLifecycle(storageKey) {
  if (typeof window === "undefined")
    return;
  const winObj = window;
  const docObj = typeof document === "undefined" ? undefined : document;
  let binding = activeBindings.get(winObj);
  if (binding === undefined) {
    const clearAll = () => {
      const current = activeBindings.get(winObj);
      if (current === undefined)
        return;
      for (const key of [...current.keys])
        removeFromSession(key);
      current.keys.clear();
      detachLifecycleIfEmpty(winObj, docObj, current);
    };
    binding = {
      keys: new Set,
      onPageHide: clearAll,
      onVisibilityChange: () => {
        if (typeof document !== "undefined" && document.visibilityState === "hidden")
          clearAll();
      }
    };
    activeBindings.set(winObj, binding);
    try {
      window.addEventListener("pagehide", binding.onPageHide);
      if (typeof document !== "undefined")
        document.addEventListener("visibilitychange", binding.onVisibilityChange);
    } catch {}
  }
  binding.keys.add(storageKey);
}
function unregisterActivityLifecycle(storageKey) {
  if (typeof window === "undefined")
    return;
  const winObj = window;
  const docObj = typeof document === "undefined" ? undefined : document;
  const binding = activeBindings.get(winObj);
  if (binding === undefined)
    return;
  binding.keys.delete(storageKey);
  detachLifecycleIfEmpty(winObj, docObj, binding);
}
function markActivity(activity, options = {}) {
  if (options.enabled === false)
    return false;
  if (typeof window === "undefined" || typeof sessionStorage === "undefined")
    return false;
  if (typeof document !== "undefined" && document.visibilityState === "hidden")
    return false;
  const routes = options.routes ?? [];
  const label = scrubExceptionText(activity, routes, 80);
  if (label === "")
    return false;
  const now = options.now ?? Date.now();
  if (!Number.isSafeInteger(now) || now <= 0)
    return false;
  const meta = sanitizeActivityMeta(options.meta, routes);
  const record = { activity: label, at: now, ...meta === undefined ? {} : { meta } };
  const storageKey = options.storageKey ?? DEFAULT_ACTIVITY_KEY;
  try {
    sessionStorage.setItem(storageKey, JSON.stringify(record));
  } catch {
    return false;
  }
  registerActivityLifecycle(storageKey);
  return true;
}
function clearActivity(storageKey = DEFAULT_ACTIVITY_KEY) {
  removeFromSession(storageKey);
  unregisterActivityLifecycle(storageKey);
}
function consumeUncleanActivity(options = {}) {
  if (options.enabled === false)
    return;
  if (typeof sessionStorage === "undefined")
    return;
  const storageKey = options.storageKey ?? DEFAULT_ACTIVITY_KEY;
  let raw = null;
  try {
    raw = sessionStorage.getItem(storageKey);
    sessionStorage.removeItem(storageKey);
  } catch {
    return;
  }
  unregisterActivityLifecycle(storageKey);
  if (raw === null || raw === "")
    return;
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return;
  }
  const record = parseActivityRecord(parsed);
  if (record === undefined)
    return;
  const now = options.now ?? Date.now();
  const maxAgeMs = options.maxAgeMs ?? DEFAULT_ACTIVITY_MAX_AGE_MS;
  const ageMs = now - record.at;
  if (!Number.isFinite(maxAgeMs) || maxAgeMs < 0 || !Number.isFinite(ageMs) || ageMs < 0 || ageMs > maxAgeMs)
    return;
  return {
    activity: record.activity,
    at: record.at,
    ageMs,
    ...record.meta === undefined ? {} : { meta: record.meta }
  };
}
var DEFAULT_PERF_CAPACITY = 300;
var DEFAULT_LONG_FRAME_MS = 50;
var DEFAULT_MAX_FRAME_MS = 1e4;
var clampWhole = (value, fallback, min, max) => typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.floor(value))) : fallback;
var round2 = (value) => Math.round(value * 100) / 100;
function defaultClock() {
  return typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : Date.now();
}
function createPerfTracker(options = {}) {
  const capacity = clampWhole(options.capacity, DEFAULT_PERF_CAPACITY, 1, DEFAULT_PERF_CAPACITY);
  const longFrameMs = typeof options.longFrameMs === "number" && Number.isFinite(options.longFrameMs) && options.longFrameMs > 0 ? options.longFrameMs : DEFAULT_LONG_FRAME_MS;
  const maxFrameMs = typeof options.maxFrameMs === "number" && Number.isFinite(options.maxFrameMs) && options.maxFrameMs > 0 ? options.maxFrameMs : DEFAULT_MAX_FRAME_MS;
  const minSamples = clampWhole(options.minSamples, 1, 1, capacity);
  const clock = options.now ?? defaultClock;
  const samples = new Float64Array(capacity);
  let writeIndex = 0;
  let count = 0;
  let totalFrames = 0;
  let lastTimestamp;
  let disposed = false;
  const pause = () => {
    lastTimestamp = undefined;
  };
  const reset = () => {
    writeIndex = 0;
    count = 0;
    totalFrames = 0;
    lastTimestamp = undefined;
  };
  const autoPause = options.autoPauseOnHidden !== false && typeof document !== "undefined";
  const boundDoc = autoPause ? document : undefined;
  const onVisibilityChange = () => {
    if (boundDoc !== undefined && boundDoc.visibilityState === "hidden")
      pause();
  };
  if (boundDoc !== undefined) {
    try {
      boundDoc.addEventListener("visibilitychange", onVisibilityChange);
    } catch {}
  }
  return {
    frame(timestamp) {
      if (disposed)
        return;
      const ts = timestamp ?? clock();
      if (!Number.isFinite(ts))
        return;
      if (lastTimestamp === undefined) {
        lastTimestamp = ts;
        return;
      }
      const dt = ts - lastTimestamp;
      lastTimestamp = ts;
      if (!Number.isFinite(dt) || dt <= 0 || dt > maxFrameMs)
        return;
      samples[writeIndex] = dt;
      writeIndex = (writeIndex + 1) % capacity;
      if (count < capacity)
        count += 1;
      totalFrames += 1;
    },
    pause,
    reset,
    flush() {
      if (disposed)
        return;
      if (count < minSamples) {
        reset();
        return;
      }
      const sorted = new Float64Array(count);
      let sum = 0;
      let longFrames = 0;
      for (let index = 0;index < count; index += 1) {
        const dt = samples[index] ?? 0;
        sorted[index] = dt;
        sum += dt;
        if (dt > longFrameMs)
          longFrames += 1;
      }
      sorted.sort();
      const avg = sum / count;
      const p50 = sorted[Math.max(0, Math.min(count - 1, Math.ceil(count * 0.5) - 1))] ?? 0;
      const p95 = sorted[Math.max(0, Math.min(count - 1, Math.ceil(count * 0.95) - 1))] ?? 0;
      const max = sorted[count - 1] ?? 0;
      const rawFps = avg > 0 ? 1000 / avg : 0;
      const snapshot = {
        sample_count: count,
        frame_count: totalFrames,
        frame_ms_avg: round2(avg),
        frame_ms_p50: round2(p50),
        frame_ms_p95: round2(p95),
        frame_ms_max: round2(max),
        fps_avg: Number.isFinite(rawFps) ? round2(rawFps) : 0,
        long_frames: longFrames
      };
      reset();
      if (options.onFlush !== undefined) {
        try {
          options.onFlush(snapshot);
        } catch {}
      }
      return snapshot;
    },
    dispose() {
      if (disposed)
        return;
      disposed = true;
      reset();
      if (boundDoc !== undefined) {
        const removable = boundDoc;
        removable.removeEventListener?.("visibilitychange", onVisibilityChange);
      }
    }
  };
}

// src/events.ts
var SCHEMA = 2;
var MARKETING_EVENTS = [
  "cta clicked",
  "outbound link opened",
  "demo played",
  "download started",
  "install command copied",
  "store link opened",
  "download link emailed",
  "download link failed",
  "analytics choice made"
];
var LIFECYCLE_EVENTS = [
  "app installed",
  "app opened",
  "cli command run",
  "mcp tool called",
  "account created",
  "signed in",
  "activated",
  "upgrade offered",
  "checkout started"
];
var SERVER_EVENTS = [
  "download served",
  "checkout completed",
  "subscription started",
  "subscription renewed",
  "subscription canceled",
  "payment failed",
  "refund issued",
  "checkout session created"
];
var SHARED_EVENTS = [...MARKETING_EVENTS, ...LIFECYCLE_EVENTS, ...SERVER_EVENTS];
var MILESTONES = [1, 3, 10, 30, 100];

// src/experiment-pick.ts
function pick(experiment, prefix, search) {
  const label = /^[a-z0-9][a-z0-9_-]{0,63}$/u;
  const { key, variants } = experiment;
  const first = variants[0];
  const valid = label.test(key) && variants.length <= 16 && new Set(variants).size === variants.length && variants.every((name) => label.test(name));
  if (!valid || typeof window === "undefined")
    return { key, variant: first, source: "fallback" };
  const scope = globalThis;
  const found = scope.__hranessExperiments;
  const held = typeof found === "object" && found !== null ? found : scope.__hranessExperiments = {};
  if (typeof held.seen !== "object" || held.seen === null)
    held.seen = {};
  const seen = held.seen;
  const before = seen[key];
  if (variants.some((name) => name === before?.variant) && ["id", "page", "override"].includes(String(before?.source))) {
    return { key, variant: before?.variant, source: before?.source };
  }
  const attempt = (read) => {
    try {
      return read() ?? undefined;
    } catch {
      return;
    }
  };
  let assignment;
  const forced = attempt(() => new URLSearchParams(search).get(`exp-${key}`));
  if (forced !== undefined && variants.some((name) => name === forced)) {
    assignment = { key, variant: forced, source: "override" };
  } else {
    const cookie = (name) => attempt(() => {
      const part = document.cookie.split(";").map((item) => item.trim()).find((item) => item.startsWith(`${name}=`));
      return part === undefined ? undefined : decodeURIComponent(part.slice(name.length + 1));
    });
    const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;
    const refused = [cookie(`${prefix}-choice`), attempt(() => localStorage.getItem(`${prefix}-choice`)), attempt(() => sessionStorage.getItem(`${prefix}-choice`))].some((value) => /(?:^|&)a=no(?:&|$)/u.test(value ?? ""));
    const stored = refused ? undefined : [
      attempt(() => JSON.parse(localStorage.getItem(`${prefix}-touch`) ?? "null")?.id),
      cookie(`${prefix}-id`)
    ].find((value) => typeof value === "string" && uuid.test(value));
    let id = stored?.toLowerCase();
    if (id === undefined) {
      if (typeof held.id !== "string" || !uuid.test(held.id)) {
        held.id = attempt(() => crypto.randomUUID()) ?? "10000000-1000-4000-8000-100000000000".replace(/[018]/gu, (digit) => (Number(digit) ^ Math.floor(Math.random() * 16) >> Number(digit) / 4).toString(16));
      }
      id = String(held.id);
    }
    let hash = 2166136261;
    for (const char of `${key}.${id}`)
      hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), 16777619);
    hash = Math.imul(hash ^ hash >>> 16, 2246822507);
    hash = Math.imul(hash ^ hash >>> 13, 3266489909);
    hash ^= hash >>> 16;
    const given = experiment.weights;
    const weights = given !== undefined && given.length === variants.length && given.every((weight) => Number.isFinite(weight) && weight >= 0) && given.some((weight) => weight > 0) ? given : variants.map(() => 1);
    let point = (hash >>> 0) / 4294967296 * weights.reduce((sum, weight) => sum + weight, 0);
    let chosen = first;
    for (const [index, name] of variants.entries()) {
      const weight = weights[index] ?? 0;
      if (weight <= 0)
        continue;
      chosen = name;
      if (point < weight)
        break;
      point -= weight;
    }
    assignment = { key, variant: chosen, source: stored === undefined ? "page" : "id" };
  }
  seen[key] = { variant: assignment.variant, source: assignment.source };
  return assignment;
}

// src/experiment-source.ts
var PICK_SOURCE = 'function pick(experiment,prefix,search){const label=/^[a-z0-9][a-z0-9_-]{0,63}$/u,{key,variants}=experiment,first=variants[0];if(!(label.test(key)&&variants.length<=16&&new Set(variants).size===variants.length&&variants.every((name)=>label.test(name)))||typeof window>"u")return{key,variant:first,source:"fallback"};const scope=globalThis,found=scope.__hranessExperiments,held=typeof found==="object"&&found!==null?found:scope.__hranessExperiments={};if(typeof held.seen!=="object"||held.seen===null)held.seen={};const seen=held.seen,before=seen[key];if(variants.some((name)=>name===before?.variant)&&["id","page","override"].includes(String(before?.source)))return{key,variant:before?.variant,source:before?.source};const attempt=(read)=>{try{return read()??undefined}catch{return}};let assignment;const forced=attempt(()=>new URLSearchParams(search).get(`exp-${key}`));if(forced!==undefined&&variants.some((name)=>name===forced))assignment={key,variant:forced,source:"override"};else{const cookie=(name)=>attempt(()=>{const part=document.cookie.split(";").map((item)=>item.trim()).find((item)=>item.startsWith(`${name}=`));return part===undefined?undefined:decodeURIComponent(part.slice(name.length+1))}),uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu,stored=[cookie(`${prefix}-choice`),attempt(()=>localStorage.getItem(`${prefix}-choice`)),attempt(()=>sessionStorage.getItem(`${prefix}-choice`))].some((value)=>/(?:^|&)a=no(?:&|$)/u.test(value??""))?undefined:[attempt(()=>JSON.parse(localStorage.getItem(`${prefix}-touch`)??"null")?.id),cookie(`${prefix}-id`)].find((value)=>typeof value==="string"&&uuid.test(value));let id=stored?.toLowerCase();if(id===undefined){if(typeof held.id!=="string"||!uuid.test(held.id))held.id=attempt(()=>crypto.randomUUID())??"10000000-1000-4000-8000-100000000000".replace(/[018]/gu,(digit)=>(Number(digit)^Math.floor(Math.random()*16)>>Number(digit)/4).toString(16));id=String(held.id)}let hash=2166136261;for(const char of`${key}.${id}`)hash=Math.imul(hash^(char.codePointAt(0)??0),16777619);hash=Math.imul(hash^hash>>>16,2246822507);hash=Math.imul(hash^hash>>>13,3266489909);hash^=hash>>>16;const given=experiment.weights,weights=given!==undefined&&given.length===variants.length&&given.every((weight)=>Number.isFinite(weight)&&weight>=0)&&given.some((weight)=>weight>0)?given:variants.map(()=>1);let point=(hash>>>0)/4294967296*weights.reduce((sum,weight)=>sum+weight,0),chosen=first;for(const[index,name]of variants.entries()){const weight=weights[index]??0;if(weight<=0)continue;chosen=name;if(point<weight)break;point-=weight}assignment={key,variant:chosen,source:stored===undefined?"page":"id"}}seen[key]={variant:assignment.variant,source:assignment.source};return assignment}';

// src/experiment.ts
var EXPERIMENT_GLOBAL = "__hranessExperiments";
var prefixOf = (site) => site.storagePrefix ?? site.siteId;
function assign(experiment, site) {
  let search = "";
  try {
    search = typeof location === "undefined" ? "" : location.search;
  } catch {}
  return pick(experiment, prefixOf(site), search);
}
function experimentScript(experiments, site) {
  const data = JSON.stringify(experiments.map(({ key, variants, weights }) => ({ key, variants, ...weights === undefined ? {} : { weights } })));
  const prefix = JSON.stringify(prefixOf(site));
  const safe = (text) => text.replace(/</gu, "\\u003c");
  return `(()=>{const pick=${PICK_SOURCE};for(const e of ${safe(data)}){try{const a=pick(e,${safe(prefix)},location.search);document.documentElement.setAttribute("data-exp-"+a.key,a.variant)}catch{}}})();`;
}
function parseAssignment(value) {
  if (typeof value !== "object" || value === null)
    return;
  const { key, variant, source } = value;
  const label = /^[a-z0-9][a-z0-9_-]{0,63}$/u;
  if (typeof key !== "string" || !label.test(key) || typeof variant !== "string" || !label.test(variant))
    return;
  if (source !== "id" && source !== "page" && source !== "override" && source !== "fallback")
    return;
  return { key, variant, source };
}
function heldExperiments() {
  const held = globalThis[EXPERIMENT_GLOBAL];
  if (typeof held !== "object" || held === null)
    return { id: undefined, assignments: [] };
  const { id, seen } = held;
  const assignments = typeof seen === "object" && seen !== null ? Object.entries(seen).flatMap(([key, entry]) => {
    const parsed = parseAssignment({ ...typeof entry === "object" ? entry : {}, key });
    return parsed === undefined ? [] : [parsed];
  }) : [];
  return { id: typeof id === "string" ? id : undefined, assignments };
}

// src/policy.ts
var REGION_TABLE = {
  eu: { analytics: "cookieless", autocapture: false, replay: false, ads: false, ask: "all" },
  uk_ch: { analytics: "persistent", autocapture: true, replay: false, ads: false, ask: "ads" },
  br: { analytics: "persistent", autocapture: true, replay: false, ads: false, ask: "ads" },
  us: { analytics: "persistent", autocapture: true, replay: true, ads: true, ask: "none" },
  row: { analytics: "persistent", autocapture: true, replay: true, ads: true, ask: "none" }
};
var EU_COUNTRIES = [
  "AT",
  "BE",
  "BG",
  "CY",
  "CZ",
  "DE",
  "DK",
  "EE",
  "ES",
  "FI",
  "FR",
  "GR",
  "HR",
  "HU",
  "IE",
  "IT",
  "LT",
  "LU",
  "LV",
  "MT",
  "NL",
  "PL",
  "PT",
  "RO",
  "SE",
  "SI",
  "SK",
  "IS",
  "LI",
  "NO",
  "AX",
  "GF",
  "GP",
  "MQ",
  "RE",
  "YT",
  "MF",
  "GG",
  "JE",
  "IM",
  "GI"
];
var UK_CH_COUNTRIES = ["GB", "CH"];
var BR_COUNTRIES = ["BR"];
var US_COUNTRIES = ["US", "PR", "GU", "VI", "AS", "MP", "UM"];
var PLACELESS_ZONE = /^(?:UTC|UCT|GMT|GMT0|GMT[+-]0|Greenwich|Universal|Zulu|Factory|Etc\/.*)$/u;
var UK_CH_ZONE = /^(?:Europe\/(?:London|Belfast|Zurich)|GB|GB-Eire)$/u;
var EU_ZONE = /^(?:Europe\/.*|Arctic\/.*|Atlantic\/(?:Reykjavik|Canary|Madeira|Azores|Faroe|Faeroe|Jan_Mayen)|Asia\/(?:Nicosia|Famagusta)|Africa\/Ceuta|Indian\/(?:Reunion|Mayotte)|America\/(?:Guadeloupe|Martinique|Cayenne|Marigot|St_Barthelemy)|Eire|Iceland|Portugal|Poland|CET|MET|EET|WET)$/u;
var BR_ZONE = /^(?:America\/(?:Sao_Paulo|Rio_Branco|Manaus|Cuiaba|Campo_Grande|Belem|Fortaleza|Recife|Araguaina|Maceio|Bahia|Santarem|Porto_Velho|Boa_Vista|Eirunepe|Noronha|Porto_Acre)|Brazil\/.*)$/u;
var US_ZONE = /^(?:America\/(?:New_York|Chicago|Denver|Los_Angeles|Phoenix|Anchorage|Juneau|Sitka|Metlakatla|Yakutat|Nome|Adak|Boise|Detroit|Menominee|Indiana\/.*|Kentucky\/.*|North_Dakota\/.*|Indianapolis|Louisville|Puerto_Rico|St_Thomas)|Pacific\/(?:Honolulu|Guam|Saipan|Pago_Pago|Midway|Wake)|US\/.*|EST|MST|HST|EST5EDT|CST6CDT|MST7MDT|PST8PDT|Navajo)$/u;
var EU_SET = new Set(EU_COUNTRIES);
var UK_CH_SET = new Set(UK_CH_COUNTRIES);
var BR_SET = new Set(BR_COUNTRIES);
var US_SET = new Set(US_COUNTRIES);
function countryCode(value) {
  if (typeof value !== "string")
    return;
  const code = value.trim().toUpperCase();
  if (!/^[A-Z]{2}$/u.test(code) || code === "XX" || code === "ZZ")
    return;
  return code;
}
function groupOfCountry(code) {
  if (EU_SET.has(code))
    return "eu";
  if (UK_CH_SET.has(code))
    return "uk_ch";
  if (BR_SET.has(code))
    return "br";
  if (US_SET.has(code))
    return "us";
  return "row";
}
function groupOfZone(zone) {
  if (typeof zone !== "string")
    return "eu";
  const name = zone.trim();
  if (name === "" || PLACELESS_ZONE.test(name))
    return "eu";
  if (UK_CH_ZONE.test(name))
    return "uk_ch";
  if (EU_ZONE.test(name))
    return "eu";
  if (BR_ZONE.test(name))
    return "br";
  if (US_ZONE.test(name))
    return "us";
  return "row";
}
function regionGroup(input) {
  const code = countryCode(input.country);
  return code === undefined ? groupOfZone(input.zone) : groupOfCountry(code);
}
function regionPolicy(input) {
  const group = regionGroup(input);
  const rule = REGION_TABLE[group];
  const analyticsChoice = input.choices?.analytics;
  const adsChoice = input.choices?.ads;
  const gpc = input.gpc === true;
  let analytics = rule.analytics;
  let autocapture = rule.autocapture;
  let replay = rule.replay;
  let ads = rule.ads;
  let ask = rule.ask;
  if (group === "eu") {
    const yes = analyticsChoice === "yes" || analyticsChoice === undefined && adsChoice === "yes";
    if (yes) {
      analytics = "persistent";
      autocapture = true;
      replay = adsChoice !== "no";
      ads = adsChoice !== "no";
    }
    if (analyticsChoice !== undefined || adsChoice !== undefined)
      ask = "none";
  } else {
    if (adsChoice === "yes") {
      replay = true;
      ads = true;
    } else if (adsChoice === "no") {
      replay = false;
      ads = false;
    }
    if (adsChoice !== undefined || analyticsChoice !== undefined)
      ask = "none";
  }
  if (analyticsChoice === "no") {
    analytics = "cookieless";
    autocapture = false;
    replay = false;
    ads = false;
    ask = "none";
  }
  if (gpc) {
    replay = false;
    ads = false;
    if (ask === "ads")
      ask = "none";
  }
  return { region_group: group, analytics, autocapture, replay, ads, ask };
}
function parseRegionResponse(value) {
  if (typeof value !== "object" || value === null)
    return;
  const record = value;
  const country = record.country === null ? null : countryCode(record.country) ?? null;
  const group = record.region_group;
  if (typeof group !== "string" || !Object.hasOwn(REGION_TABLE, group))
    return;
  const gpc = record.gpc === true;
  const region = group;
  return { country, region_group: region, gpc, policy: policyForGroup(region, gpc, {}) };
}
var GROUP_COUNTRY = { eu: "DE", uk_ch: "GB", br: "BR", us: "US", row: "JP" };
function policyForGroup(group, gpc, choices) {
  return regionPolicy({ country: GROUP_COUNTRY[group], gpc, choices });
}

// src/browser.ts
var OFF = {
  track() {},
  trackNth() {},
  captureError() {},
  markActivity: () => false,
  clearActivity() {},
  consumeUncleanActivity: () => {
    return;
  },
  describe() {},
  expose() {},
  identify: () => false,
  reset() {},
  choose() {},
  privacyChoices() {},
  distinctId: () => {
    return;
  },
  firstRef: () => {
    return;
  },
  carry: () => ({}),
  policy: () => {
    return;
  },
  counting: () => false
};
function readCookie(name) {
  try {
    const part = document.cookie.split(";").map((item) => item.trim()).find((item) => item.startsWith(`${name}=`));
    return part === undefined ? undefined : decodeURIComponent(part.slice(name.length + 1));
  } catch {
    return;
  }
}
function writeCookie(name, value, maxAge = ID_MAX_AGE_SECONDS) {
  try {
    document.cookie = `${name}=${value === undefined ? "" : encodeURIComponent(value)}; max-age=${String(value === undefined ? 0 : maxAge)}; path=/; secure; samesite=lax`;
  } catch {}
}
function readLocal(key) {
  try {
    return localStorage.getItem(key) ?? undefined;
  } catch {
    return;
  }
}
function writeLocal(key, value) {
  try {
    if (value === undefined)
      localStorage.removeItem(key);
    else
      localStorage.setItem(key, value);
  } catch {}
}
function createAnalytics(config) {
  if (typeof window === "undefined" || typeof document === "undefined")
    return OFF;
  const trafficOnly = config.preset === "traffic";
  const prefix = config.storagePrefix ?? config.siteId;
  const keys = { id: `${prefix}-id`, choice: `${prefix}-choice`, touch: `${prefix}-touch`, activity: `${prefix}-activity` };
  const words = config.words ?? ENGLISH;
  const linked = trafficOnly ? undefined : linkChoice(location.search);
  if (linked !== undefined) {
    store(mergeChoices(storedChoices(), { ...linked, at: Date.now() }));
    const rest = new URLSearchParams(location.search);
    rest.delete("analytics");
    rest.delete("ads");
    const query = rest.toString();
    history.replaceState(history.state, "", location.pathname + (query ? `?${query}` : "") + location.hash);
    if (linked.analytics === "no")
      forget();
  }
  const native = config.native?.() ?? false;
  const runs = config.token !== "" && !native && !navigator.webdriver && config.hosts.includes(location.hostname);
  if (!runs)
    return OFF;
  const routes = [...config.clean?.routes ?? [], ...config.privatePaths ?? []];
  const seen = snapshotArrival() ?? { path: location.pathname, search: location.search, referrer: document.referrer };
  const arrival = arrivalOf(seen.path, seen.search, seen.referrer, config.contentParams ?? [], routes);
  const referringDomain = arrival.referrer === "" ? "" : new URL(arrival.referrer).hostname;
  const ownReferrer = (config.channel?.ownHosts ?? config.hosts).some((host) => referringDomain === host || referringDomain.endsWith(`.${host}`));
  const tags = new URLSearchParams(arrival.search);
  const searchAd = (tags.has("gclid") || tags.has("msclkid")) && !tags.has("utm_medium");
  const pageviewAttribution = {
    ...referringDomain === "" || ownReferrer ? {} : { $referrer: arrival.referrer, $referring_domain: referringDomain },
    ...searchAd ? { utm_medium: "cpc" } : {}
  };
  let on = true;
  let client;
  let policy;
  let queue = [];
  let facts = {};
  let touch;
  let distinct;
  let identified;
  const counts = new Map;
  const exposed = new Map;
  const reexpose = () => {
    for (const [key, variant] of exposed)
      send("$feature_flag_called", { $feature_flag: key, $feature_flag_response: variant });
  };
  let adsStarted = false;
  function storedChoices() {
    let session;
    try {
      session = sessionStorage.getItem(keys.choice) ?? undefined;
    } catch {}
    return mergeChoices(parseChoices(readLocal(keys.choice)), parseChoices(readCookie(keys.choice)), parseChoices(session));
  }
  function store(choices) {
    const value = formatChoices(choices);
    writeLocal(keys.choice, value === "" ? undefined : value);
    writeCookie(keys.choice, value === "" ? undefined : value);
  }
  function forget() {
    writeCookie(keys.id, undefined);
    writeLocal(keys.touch, undefined);
    try {
      sessionStorage.removeItem(keys.touch);
    } catch {}
    clearActivity(keys.activity);
    adsOff();
  }
  function adsOff() {
    for (const name of ["_fbp", "_fbc"]) {
      for (const domain of ["", `; domain=${location.hostname}`, `; domain=.${location.hostname}`]) {
        try {
          document.cookie = `${name}=; max-age=0; path=/${domain}`;
        } catch {}
      }
    }
    config.onAdsOff?.();
  }
  const gpc = () => navigator.globalPrivacyControl === true;
  const zone = () => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone;
    } catch {
      return;
    }
  };
  const isPrivate = (path) => matchRoute(path, config.privatePaths ?? []) !== undefined;
  async function region() {
    const injected = parseRegionResponse(window.__hranessRegion);
    if (injected)
      return injected.country;
    if (config.regionUrl === false)
      return null;
    try {
      const controller = new AbortController;
      const timer = setTimeout(() => {
        controller.abort();
      }, 1500);
      const response = await fetch(regionAddress(config.regionUrl ?? "/api/region", zone()), { credentials: "omit", signal: controller.signal });
      clearTimeout(timer);
      return parseRegionResponse(response.ok ? await response.json() : undefined)?.country ?? null;
    } catch {
      return null;
    }
  }
  let country = null;
  const currentPolicy = () => regionPolicy({ country, zone: zone(), gpc: gpc(), choices: trafficOnly ? { analytics: "no" } : storedChoices() });
  function startAds() {
    if (adsStarted || policy?.ads !== true)
      return;
    adsStarted = true;
    config.onAds?.({ fbclid: arrival.fbclid, href: adsAddress(location.href), allowed: () => policy?.ads === true });
  }
  let base = {};
  let generation = 0;
  let errors = 0;
  let earlyErrors = [];
  let posthogExceptionsActive = false;
  let errorListenersAttached = false;
  let analyticsOptOut = linked?.analytics === "no" ? true : linked?.analytics === "yes" ? false : undefined;
  const optedOut = () => analyticsOptOut === true || analyticsOptOut === undefined && storedChoices().analytics === "no";
  const tidy = afterFirstPageview(() => {
    const clean = withoutTracking(location.href);
    if (clean !== null)
      history.replaceState(history.state, "", clean);
  });
  function sendException(payload) {
    if (!client || !on || trafficOnly || optedOut())
      return;
    client.capture("$exception", payload, { send_instantly: true });
  }
  function recordException(payload) {
    if (!on || trafficOnly || optedOut())
      return;
    if (client !== undefined)
      sendException(payload);
    else if (earlyErrors.length < EARLY_ERROR_LIMIT)
      earlyErrors.push(payload);
  }
  function onWindowError(event) {
    if (!on || trafficOnly || optedOut())
      return;
    const resource = firstPartyResourceError(event.target, location.href, config.hosts, routes);
    if (resource !== undefined) {
      recordException(buildExceptionPayload({ name: "ResourceLoadError", message: `Failed to load ${resource.tag} ${resource.url}` }, {
        mechanism: { handled: false, type: "onresourceerror", source: client ? "runtime" : "early_boot", synthetic: true },
        fallbackType: "ResourceLoadError",
        filename: resource.url,
        routes,
        currentUrl: location.href
      }));
      return;
    }
    if (posthogExceptionsActive)
      return;
    const target = event.target;
    if (target !== null && target !== undefined && target !== window)
      return;
    const errEvent = event;
    const rawError = errEvent.error;
    const rawMessage = typeof errEvent.message === "string" && errEvent.message !== "" ? errEvent.message : undefined;
    const rawFilename = typeof errEvent.filename === "string" && errEvent.filename !== "" ? errEvent.filename : undefined;
    if (rawMessage === "Script error." && (rawError === undefined || rawError === null) && rawFilename === undefined)
      return;
    const lineno = typeof errEvent.lineno === "number" ? errEvent.lineno : undefined;
    const colno = typeof errEvent.colno === "number" ? errEvent.colno : undefined;
    recordException(buildExceptionPayload(rawError ?? rawMessage ?? "Uncaught error", {
      mechanism: { handled: false, type: "onerror", source: "early_boot" },
      ...rawMessage === undefined ? {} : { fallbackMessage: rawMessage },
      ...rawFilename === undefined ? {} : { filename: rawFilename },
      ...lineno === undefined ? {} : { lineno },
      ...colno === undefined ? {} : { colno },
      routes,
      currentUrl: location.href
    }));
  }
  function onUnhandledRejection(event) {
    if (!on || trafficOnly || optedOut() || posthogExceptionsActive)
      return;
    const reason = event.reason;
    recordException(buildExceptionPayload(reason, {
      mechanism: { handled: false, type: "onunhandledrejection", source: "early_boot" },
      fallbackType: "UnhandledRejection",
      fallbackMessage: "Unhandled promise rejection",
      routes,
      currentUrl: location.href
    }));
  }
  function onVitePreloadError(event) {
    if (!on || trafficOnly || optedOut())
      return;
    const raw = event.payload ?? event.detail;
    recordException(buildExceptionPayload(raw, {
      mechanism: { handled: false, type: "vite:preloadError", source: client ? "runtime" : "early_boot" },
      fallbackType: "ChunkLoadError",
      fallbackMessage: "Failed to preload dynamic module",
      routes,
      currentUrl: location.href
    }));
  }
  function attachEarlyErrorListeners() {
    if (trafficOnly || errorListenersAttached)
      return;
    errorListenersAttached = true;
    window.addEventListener("error", onWindowError, true);
    window.addEventListener("unhandledrejection", onUnhandledRejection);
    window.addEventListener("vite:preloadError", onVitePreloadError);
  }
  function handoffRuntimeErrorListeners() {
    posthogExceptionsActive = true;
    const removable = window;
    removable.removeEventListener?.("unhandledrejection", onUnhandledRejection);
  }
  function detachAllErrorListeners() {
    posthogExceptionsActive = true;
    if (!errorListenersAttached)
      return;
    errorListenersAttached = false;
    const removable = window;
    removable.removeEventListener?.("error", onWindowError, true);
    removable.removeEventListener?.("unhandledrejection", onUnhandledRejection);
    removable.removeEventListener?.("vite:preloadError", onVitePreloadError);
  }
  function persist() {
    const now = Date.now();
    let stored;
    try {
      stored = JSON.parse(readLocal(keys.touch) ?? "null");
    } catch {
      stored = undefined;
    }
    const kept = parseFirstTouch(stored?.touch);
    const before = kept === undefined ? undefined : { ...kept, landing: routePattern(kept.landing, routes) };
    const session = sessionFor(stored?.session, now);
    distinct = visitId(stored?.id) ?? visitId(readCookie(keys.id)) ?? visitId(heldExperiments().id) ?? crypto.randomUUID();
    identified = accountId(stored?.account);
    touch = remember(before, new Date(now), arrival, {
      surface: String(base.surface),
      ...config.landingKind?.(arrival.path) === undefined ? {} : { landingKind: config.landingKind(arrival.path) ?? "" },
      ...config.channel === undefined ? {} : { channel: config.channel }
    });
    writeCookie(keys.id, distinct);
    saveRecord(session);
    return session;
  }
  async function boot(session, name) {
    if (policy === undefined)
      return;
    const caps = capabilities(policy, config.preset, isPrivate(location.pathname));
    const [{ default: posthog }] = await Promise.all([
      import("posthog-js/dist/module.no-external.js"),
      trafficOnly ? Promise.resolve() : import("posthog-js/dist/exception-autocapture.js"),
      trafficOnly ? Promise.resolve() : caps.vitalsAttribution ? import("posthog-js/dist/web-vitals-with-attribution.js") : import("posthog-js/dist/web-vitals.js"),
      caps.heatmaps ? import("posthog-js/dist/dead-clicks-autocapture.js") : Promise.resolve(),
      caps.replay ? import("posthog-js/dist/posthog-recorder.js") : Promise.resolve()
    ]);
    if (!on)
      return;
    const root = posthog;
    const mine = ++generation;
    const options = {
      ...posthogOptions({ config, policy, caps, distinctId: identified ?? distinct, identified: identified !== undefined, sessionId: session?.id }),
      before_send: (event) => {
        if (event === null || !on || mine !== generation)
          return null;
        if (trafficOnly && event.event !== "$pageview")
          return null;
        if (policy?.analytics === "persistent")
          touchSession(event.properties?.$session_id);
        if (event.event === "$exception" && (optedOut() || ++errors > 5))
          return null;
        if (event.event !== undefined && ["$autocapture", "$rageclick", "$dead_click"].includes(event.event) && fromPrivateElement(event.properties))
          return null;
        const kept = isPrivate(location.pathname) ? onPrivatePath(event) : event;
        if (kept === null)
          return null;
        const allowProps = config.clean?.allowProps;
        const cleaned = cleanEvent({ ...kept, properties: { ...kept.properties, ...facts, ...event.event === "$pageview" ? pageviewAttribution : {} } }, allowProps === undefined ? { routes } : { routes, allowProps: [...allowProps, ...Object.keys(facts)] });
        queueMicrotask(() => {
          tidy(event.event);
        });
        return cleaned;
      }
    };
    if (!trafficOnly)
      handoffRuntimeErrorListeners();
    if (name === undefined) {
      root.init(config.token, options);
      return root;
    }
    const made = root.init(config.token, options, name);
    return made;
  }
  async function load() {
    country = await region();
    policy = currentPolicy();
    if (!trafficOnly) {
      if (policy.analytics !== "persistent")
        forget();
      else if (!policy.ads)
        adsOff();
    }
    base = {
      site_id: config.siteId,
      surface: config.surface ?? (config.preset === "app" ? "web_app" : config.preset === "docs" ? "docs" : "site"),
      schema: SCHEMA,
      page_kind: config.pageKind,
      consent_mode: policy.analytics,
      region_group: policy.region_group
    };
    let session;
    if (policy.analytics === "persistent") {
      session = persist();
      if (touch !== undefined)
        Object.assign(base, firstTouchProps(touch));
    } else {
      const one = remember(undefined, new Date, arrival, config.channel === undefined ? {} : { channel: config.channel });
      Object.assign(base, firstTouchProps(one));
      delete base.active_days;
      delete base.returning;
    }
    Object.assign(base, arrivalProps(arrival, config.channel ?? {}));
    facts = { ...base, ...facts };
    const ph = await boot(session);
    if (ph === undefined)
      return;
    client = ph;
    if (identified !== undefined)
      ph.identify(identified);
    if (optedOut())
      earlyErrors = [];
    else {
      for (const payload of earlyErrors)
        sendException(payload);
      earlyErrors = [];
    }
    for (const [event, props] of queue)
      send(event, props);
    queue = [];
    if (!trafficOnly)
      watchNavigation();
    startAds();
    if (policy.ask !== "none")
      setTimeout(() => {
        ask(policy?.ask ?? "none");
      }, config.askDelayMs ?? 2500);
  }
  async function upgrade() {
    const old = client;
    if (old === undefined || policy?.analytics !== "persistent")
      return;
    const session = persist();
    facts = { ...facts, ...touch === undefined ? {} : firstTouchProps(touch), consent_mode: policy.analytics };
    const ph = await boot(session, "persistent");
    if (ph === undefined)
      return;
    old.stopSessionRecording();
    old.set_config({ autocapture: false, capture_pageview: false, capture_pageleave: false, rageclick: false, capture_dead_clicks: false, capture_heatmaps: false });
    client = ph;
    if (identified !== undefined)
      ph.identify(identified);
    reexpose();
  }
  function saveRecord(session) {
    if (distinct === undefined || touch === undefined)
      return;
    writeLocal(keys.touch, JSON.stringify({ id: distinct, account: identified, session, touch }));
  }
  let sessionRecord;
  function touchSession(id) {
    const now = Date.now();
    const current = visitId(id);
    if (current === undefined)
      return;
    sessionRecord = sessionRecord?.id === current ? { ...sessionRecord, last: now } : { id: current, started: now, last: now };
    saveRecord(sessionRecord);
  }
  function watchNavigation() {
    let last = location.pathname;
    const check = () => {
      if (location.pathname === last)
        return;
      last = location.pathname;
      if (isPrivate(last))
        client?.stopSessionRecording();
    };
    window.addEventListener("popstate", check);
    for (const method of ["pushState", "replaceState"]) {
      const original = history[method].bind(history);
      history[method] = (...args) => {
        original(...args);
        check();
      };
    }
  }
  function send(event, props) {
    if (!client || !on)
      return;
    client.capture(event, props, { send_instantly: true });
  }
  function say(text) {
    const bar = banner();
    const line = document.createElement("p");
    line.textContent = text;
    bar.append(line);
    mount(bar);
    setTimeout(() => {
      bar.remove();
    }, 6000);
  }
  function mount(bar) {
    const body = document.body;
    if (body !== null)
      body.append(bar);
    else
      document.addEventListener("DOMContentLoaded", () => {
        document.body.append(bar);
      }, { once: true });
  }
  function banner() {
    document.querySelector(".hra-consent")?.remove();
    const made = document.createElement("aside");
    made.className = "hra-consent";
    made.setAttribute("role", "region");
    made.setAttribute("aria-label", words.privacy);
    return made;
  }
  function ask(scope) {
    if (scope === "none" || document.querySelector(".hra-consent"))
      return;
    const bar = banner();
    const text = document.createElement("p");
    text.textContent = `${scope === "all" ? words.allBody : words.adsBody} `;
    const link = document.createElement("a");
    link.href = config.privacyHref ?? "/privacy";
    link.textContent = words.privacy;
    text.append(link);
    const buttons = document.createElement("div");
    for (const choice of ["no", "yes"]) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `hra-consent-${choice}`;
      button.textContent = choice === "yes" ? words.allow : words.decline;
      button.addEventListener("click", () => {
        api.choose(scope, choice);
        bar.remove();
      });
      buttons.append(button);
    }
    bar.append(text, buttons);
    mount(bar);
  }
  const api = {
    track(event, props) {
      if (!on)
        return;
      const sent = { ...props ?? {} };
      if (client)
        send(event, sent);
      else if (queue.length < 50)
        queue.push([event, sent]);
    },
    trackNth(event, props) {
      if (!on)
        return;
      const kind = props?.kind;
      const key = `${event}:${typeof kind === "string" ? kind : ""}`;
      const nth = (counts.get(key) ?? 0) + 1;
      counts.set(key, nth);
      if (MILESTONES.includes(nth))
        api.track(event, { ...props ?? {}, nth });
    },
    captureError(error, context) {
      if (!on || trafficOnly || optedOut())
        return;
      recordException(buildExceptionPayload(error, {
        mechanism: { handled: true, type: "captureError", source: client ? "runtime" : "early_boot" },
        ...context === undefined ? {} : { context },
        routes,
        currentUrl: location.href
      }));
    },
    markActivity(activity, meta) {
      if (!on || trafficOnly || policy?.analytics !== "persistent")
        return false;
      return markActivity(activity, {
        storageKey: keys.activity,
        ...meta === undefined ? {} : { meta },
        routes,
        enabled: true
      });
    },
    clearActivity() {
      if (trafficOnly)
        return;
      clearActivity(keys.activity);
    },
    consumeUncleanActivity() {
      if (!on || trafficOnly || optedOut())
        return;
      return consumeUncleanActivity({ storageKey: keys.activity, enabled: true });
    },
    describe(props) {
      facts = { ...facts, ...props };
    },
    expose(assignment) {
      const parsed = parseAssignment(assignment);
      if (!on || parsed === undefined || parsed.source !== "id" && parsed.source !== "page" || exposed.has(parsed.key))
        return;
      exposed.set(parsed.key, parsed.variant);
      api.describe({ [`$feature/${parsed.key}`]: parsed.variant });
      const props = { $feature_flag: parsed.key, $feature_flag_response: parsed.variant };
      if (client)
        send("$feature_flag_called", props);
      else if (queue.length < 50)
        queue.push(["$feature_flag_called", props]);
    },
    identify(account, person = {}) {
      const id = accountId(account);
      if (id === undefined || policy?.analytics !== "persistent" || !client)
        return false;
      identified = id;
      saveRecord(sessionRecord);
      const once = touch === undefined ? {} : firstTouchProps(touch);
      client.identify(id, { ...person }, once);
      return true;
    },
    reset() {
      identified = undefined;
      if (!client || policy?.analytics !== "persistent")
        return;
      client.reset();
      distinct = crypto.randomUUID();
      writeCookie(keys.id, distinct);
      saveRecord(sessionRecord);
    },
    choose(scope, choice) {
      if (trafficOnly)
        return;
      if (scope === "all")
        analyticsOptOut = choice === "no";
      const before = storedChoices();
      const next = scope === "all" ? { analytics: choice, ads: choice } : { ...before, ads: choice };
      store({ ...next, at: Date.now() });
      send("analytics choice made", { choice, scope });
      const was = policy;
      policy = currentPolicy();
      if (choice === "no") {
        client?.stopSessionRecording();
        if (scope === "all") {
          earlyErrors = [];
          forget();
        } else
          adsOff();
      } else {
        if (was !== undefined && was.analytics !== "persistent" && policy.analytics === "persistent")
          upgrade().catch(() => {
            return;
          });
        startAds();
      }
    },
    privacyChoices() {
      if (trafficOnly)
        return;
      store({ ...storedChoices(), ads: "no", at: Date.now() });
      client?.stopSessionRecording();
      adsOff();
      if (policy)
        policy = { ...policy, ads: false, replay: false };
      say(words.adsOff);
    },
    distinctId: () => policy?.analytics === "persistent" && client ? client.get_distinct_id() : undefined,
    firstRef: () => touch === undefined ? refOf(arrival.search) : touch.ref,
    carry() {
      const ref = touch === undefined ? refOf(arrival.search) : touch.ref;
      const source = touch?.source;
      return { ...ref === undefined ? {} : { ref }, ...source === undefined || source === "" ? {} : { first_source: source } };
    },
    policy: () => policy,
    counting: () => on
  };
  const stop = () => {
    on = false;
    queue = [];
    earlyErrors = [];
    detachAllErrorListeners();
  };
  attachEarlyErrorListeners();
  const begin = () => void load().catch(stop);
  const idle = () => {
    if ("requestIdleCallback" in window)
      requestIdleCallback(begin, { timeout: 4000 });
    else
      setTimeout(begin, 1500);
  };
  if (document.readyState === "complete")
    idle();
  else
    window.addEventListener("load", idle, { once: true });
  if (linked !== undefined)
    say(linked.analytics === "no" ? words.off : linked.ads === "no" ? words.adsOff : words.on);
  for (const assignment of heldExperiments().assignments)
    api.expose(assignment);
  return api;
}
export {
  withoutTracking,
  visitId,
  snapshotArrival,
  sessionFor,
  regionAddress,
  refOf,
  refLabel,
  posthogOptions,
  parseChoices,
  onPrivatePath,
  mergeChoices,
  markActivity,
  linkChoice,
  fromPrivateElement,
  formatChoices,
  firstTouchProps,
  experimentScript,
  createPerfTracker,
  createAnalytics,
  consumeUncleanActivity,
  clearActivity,
  cleanUrl,
  cleanProps,
  channelOf,
  carryRef,
  capabilities,
  assign,
  arrivalOf,
  afterFirstPageview,
  adsAddress,
  accountId,
  ID_MAX_AGE_SECONDS,
  ENGLISH,
  EARLY_ERROR_LIMIT,
  DEFAULT_PRIVATE_SELECTOR,
  DEFAULT_PERF_CAPACITY,
  DEFAULT_MAX_FRAME_MS,
  DEFAULT_LONG_FRAME_MS,
  DEFAULT_ACTIVITY_KEY,
  ARRIVAL_SCRIPT
};

//# debugId=CF26A2A0EB6E274064756E2164756E21
