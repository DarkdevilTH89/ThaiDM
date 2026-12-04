/**
 * ไทยDM for Firefox — background event page.
 *
 * Firefox-specific capture strategy:
 *   1. webRequest.onHeadersReceived (blocking) looks at every top-level / frame
 *      response. If it looks like a file download, the URL is handed to the ไทยDM
 *      desktop app and the request is cancelled *before* Firefox starts a download
 *      (no save dialog, no half-written .part file).
 *   2. downloads.onCreated is a safety net for anything step 1 can't see
 *      (downloads started by other add-ons, "Save Link As…", etc.).
 * If the desktop app is offline, Firefox downloads normally.
 */
"use strict";

const { getSettings, saveSettings, bridgeBase, isHttpUrl, isMediaUrl, hostMatches, MEDIA_HOSTS } = globalThis.ThaiDM;

const HEALTH_TIMEOUT_MS = 600;
const HEALTH_CACHE_MS = 3000;
const ADD_TIMEOUT_MS = 4000;
const MB = 1024 * 1024;

const MENU = Object.freeze({
  LINK: "thaidm-link",
  MEDIA: "thaidm-media",
  PAGE: "thaidm-page",
  TAB: "thaidm-tab",
});

// MIME types that are never rendered inline by Firefox — always a download.
const DOWNLOAD_MIMES = new Set([
  "application/octet-stream",
  "application/zip",
  "application/x-zip-compressed",
  "application/x-rar-compressed",
  "application/vnd.rar",
  "application/x-7z-compressed",
  "application/x-tar",
  "application/gzip",
  "application/x-gzip",
  "application/x-iso9660-image",
  "application/x-msdownload",
  "application/x-msdos-program",
  "application/x-msi",
  "application/x-apple-diskimage",
  "application/vnd.android.package-archive",
  "application/x-debian-package",
  "application/x-rpm",
  "binary/octet-stream",
  "application/force-download",
  "application/download",
]);

const NEVER_CAPTURE_INLINE = new Set([
  "application/json",
  "application/xml",
  "application/xhtml+xml",
  "application/javascript",
  "application/rss+xml",
  "application/atom+xml",
]);

// ---------------------------------------------------------------------------
// Bridge
// ---------------------------------------------------------------------------

let healthCache = { at: 0, online: false, info: null };

async function fetchWithTimeout(url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal, cache: "no-store" });
  } finally {
    clearTimeout(timer);
  }
}

async function pingBridge({ force = false } = {}) {
  if (!force && Date.now() - healthCache.at < HEALTH_CACHE_MS) return healthCache;
  const settings = await getSettings();
  let result = { online: false, info: null };
  try {
    const resp = await fetchWithTimeout(`${bridgeBase(settings)}/health`, { method: "GET" }, HEALTH_TIMEOUT_MS);
    if (resp.ok) {
      const info = await resp.json();
      result = { online: info?.status === "ok", info };
    }
  } catch {
    // offline
  }
  healthCache = { ...result, at: Date.now(), port: settings.bridgePort };
  return healthCache;
}

function resolveAutoStart(explicit, settings) {
  if (typeof explicit === "boolean") return explicit;
  if (settings.autoStart === "always") return true;
  if (settings.autoStart === "never") return false;
  return undefined; // let the desktop app decide
}

async function getCookiesHeader(url, cookieStoreId) {
  if (!browser.cookies?.getAll || !isHttpUrl(url)) return undefined;
  try {
    const query = cookieStoreId ? { url, storeId: cookieStoreId } : { url };
    const list = await browser.cookies.getAll(query);
    if (!Array.isArray(list) || list.length === 0) return undefined;
    return list.map((c) => `${c.name}=${c.value}`).join("; ");
  } catch {
    return undefined;
  }
}

async function sendToBridge(payload) {
  const settings = await getSettings();
  const cookies = payload.cookies ?? (await getCookiesHeader(payload.url, payload.cookieStoreId));
  const body = {
    url: payload.url,
    filename: payload.filename || undefined,
    referrer: payload.referrer || undefined,
    user_agent: navigator.userAgent,
    cookies: cookies || undefined,
    is_media: typeof payload.is_media === "boolean" ? payload.is_media : isMediaUrl(payload.url),
    auto_start: resolveAutoStart(payload.auto_start, settings),
  };

  try {
    const resp = await fetchWithTimeout(
      `${bridgeBase(settings)}/add`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(body),
      },
      ADD_TIMEOUT_MS
    );
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || data.accepted === false) {
      return { ok: false, offline: false, message: data.message || `ไทยDM returned HTTP ${resp.status}` };
    }
    healthCache = { ...healthCache, online: true, at: Date.now() };
    return { ok: true, offline: false, message: data.message || "Sent to ไทยDM.", autoStarted: Boolean(data.auto_started) };
  } catch {
    healthCache = { ...healthCache, online: false, at: Date.now() };
    return { ok: false, offline: true, message: "ไทยDM desktop app is not running." };
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function notify(message, title = "ไทยDM") {
  const settings = await getSettings();
  if (!settings.notify) return;
  try {
    await browser.notifications.create({
      type: "basic",
      iconUrl: browser.runtime.getURL("icons/icon48.png"),
      title,
      message,
    });
  } catch {
    // notifications unavailable
  }
}

function headerValue(headers, name) {
  const lower = name.toLowerCase();
  const h = (headers || []).find((x) => x.name.toLowerCase() === lower);
  return h ? String(h.value || "") : "";
}

function basename(path) {
  if (!path) return "";
  const parts = String(path).replace(/\\/g, "/").split("/").filter(Boolean);
  return parts.length ? parts[parts.length - 1] : "";
}

function safeDecode(s) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** Parses RFC 6266 Content-Disposition. Returns { attachment, filename }. */
function parseContentDisposition(value) {
  if (!value) return { attachment: false, filename: "" };
  const attachment = /^\s*attachment/i.test(value);
  let filename = "";
  const star = value.match(/filename\*\s*=\s*([^']*)'[^']*'([^;]+)/i);
  if (star) {
    filename = safeDecode(star[2].trim().replace(/^"|"$/g, ""));
  } else {
    const plain = value.match(/filename\s*=\s*("((?:\\.|[^"\\])*)"|[^;]+)/i);
    if (plain) filename = (plain[2] ?? plain[1]).trim().replace(/\\(.)/g, "$1");
  }
  return { attachment, filename: basename(filename) };
}

function filenameFromUrl(url) {
  try {
    return basename(safeDecode(new URL(url).pathname));
  } catch {
    return "";
  }
}

function extOf(filename) {
  const m = String(filename || "").toLowerCase().match(/\.([a-z0-9]{1,10})$/);
  return m ? m[1] : "";
}

function responseSize(headers) {
  const range = headerValue(headers, "content-range").match(/\/(\d+)\s*$/);
  if (range) return Number(range[1]);
  const len = Number.parseInt(headerValue(headers, "content-length"), 10);
  return Number.isFinite(len) ? len : -1;
}

function isExcluded(settings, ...urls) {
  if (!settings.excludedHosts.length) return false;
  return urls.some((u) => {
    try {
      const host = new URL(u).hostname;
      return settings.excludedHosts.some((d) => hostMatches(host, d));
    } catch {
      return false;
    }
  });
}

/**
 * Decides whether a response is a download we should hand to ไทยDM.
 * Returns { capture: boolean, filename }.
 */
function evaluateResponse({ url, type, headers }, settings) {
  const mime = headerValue(headers, "content-type").split(";")[0].trim().toLowerCase();
  const cd = parseContentDisposition(headerValue(headers, "content-disposition"));
  const filename = cd.filename || filenameFromUrl(url);
  const ext = extOf(filename);
  const size = responseSize(headers);

  // Pages, feeds, scripts — never a download unless the server forces it.
  if (!cd.attachment && (mime.startsWith("text/") || NEVER_CAPTURE_INLINE.has(mime))) {
    return { capture: false, filename };
  }
  // Embedded frames (inline PDF viewers, players) only count when forced to download.
  if (type === "sub_frame" && !cd.attachment && !DOWNLOAD_MIMES.has(mime)) {
    return { capture: false, filename };
  }

  if (ext && settings.captureExtensions.includes(ext)) {
    const tooSmall = size >= 0 && size < settings.minSizeKB * 1024;
    return { capture: !tooSmall, filename };
  }

  const isBinary = cd.attachment || DOWNLOAD_MIMES.has(mime);
  if (isBinary && settings.largeFileMB > 0 && size >= settings.largeFileMB * MB) {
    return { capture: true, filename };
  }
  return { capture: false, filename };
}

async function closeIfBlankDownloadTab(tabId) {
  if (typeof tabId !== "number" || tabId < 0) return;
  try {
    const tab = await browser.tabs.get(tabId);
    // A link with target=_blank opens a fresh tab that would stay empty after we cancel.
    if (tab && (tab.url === "about:blank" || tab.url === "about:newtab") && typeof tab.openerTabId === "number") {
      await browser.tabs.remove(tabId);
    }
  } catch {
    // tab already gone
  }
}

// ---------------------------------------------------------------------------
// 1. Pre-download capture (Firefox blocking webRequest)
// ---------------------------------------------------------------------------

async function onHeadersReceived(details) {
  try {
    if (details.method !== "GET") return {};
    if (details.statusCode < 200 || details.statusCode >= 300) return {};
    if (!isHttpUrl(details.url)) return {};

    const settings = await getSettings();
    if (!settings.captureEnabled) return {};
    if (details.incognito && settings.skipPrivate) return {};
    if (isExcluded(settings, details.url, details.originUrl, details.documentUrl)) return {};

    const verdict = evaluateResponse(
      { url: details.url, type: details.type, headers: details.responseHeaders },
      settings
    );
    if (!verdict.capture) return {};

    const health = await pingBridge();
    if (!health.online) return {}; // let Firefox download it

    const result = await sendToBridge({
      url: details.url,
      filename: verdict.filename,
      referrer: details.originUrl || details.documentUrl,
      is_media: false,
    });
    if (!result.ok) return {};

    notify(`${verdict.filename || "Download"} → ${result.message}`);
    if (details.type === "main_frame") {
      setTimeout(() => closeIfBlankDownloadTab(details.tabId), 50);
    }
    return { cancel: true };
  } catch (err) {
    console.warn("[ThaiDM] capture error", err);
    return {};
  }
}

browser.webRequest.onHeadersReceived.addListener(
  onHeadersReceived,
  { urls: ["http://*/*", "https://*/*"], types: ["main_frame", "sub_frame"] },
  ["blocking", "responseHeaders"]
);

// ---------------------------------------------------------------------------
// 2. Safety net: downloads Firefox already started
// ---------------------------------------------------------------------------

browser.downloads.onCreated.addListener(async (item) => {
  try {
    if (!isHttpUrl(item.url)) return; // blob:, data:, file:
    const settings = await getSettings();
    if (!settings.captureEnabled) return;
    if (item.incognito && settings.skipPrivate) return;
    if (isExcluded(settings, item.url, item.referrer)) return;

    const filename = basename(item.filename) || filenameFromUrl(item.url);
    const ext = extOf(filename);
    const size = typeof item.totalBytes === "number" ? item.totalBytes : -1;
    const extMatch = ext && settings.captureExtensions.includes(ext) && !(size >= 0 && size < settings.minSizeKB * 1024);
    const bigEnough = settings.largeFileMB > 0 && size >= settings.largeFileMB * MB;
    if (!extMatch && !bigEnough) return;

    const health = await pingBridge();
    if (!health.online) return;

    const result = await sendToBridge({ url: item.url, filename, referrer: item.referrer, is_media: false });
    if (!result.ok) return;

    await browser.downloads.cancel(item.id).catch(() => {});
    await browser.downloads.erase({ id: item.id }).catch(() => {});
    notify(`${filename || "Download"} → ${result.message}`);
  } catch (err) {
    console.warn("[ThaiDM] downloads.onCreated error", err);
  }
});

// ---------------------------------------------------------------------------
// Context menus (Firefox `menus` API, incl. tab-strip menu)
// ---------------------------------------------------------------------------

function mediaPatterns() {
  return MEDIA_HOSTS.flatMap((d) => [`*://${d}/*`, `*://*.${d}/*`]);
}

async function createMenus() {
  await browser.menus.removeAll();
  const icons = { 16: "icons/icon16.png", 32: "icons/icon48.png" };
  browser.menus.create({ id: MENU.LINK, title: "Download link with ไทยDM", contexts: ["link"], icons });
  browser.menus.create({ id: MENU.MEDIA, title: "Download this media with ไทยDM", contexts: ["video", "audio", "image"], icons });
  browser.menus.create({
    id: MENU.PAGE,
    title: "Grab video from this page with ไทยDM",
    contexts: ["page", "frame"],
    documentUrlPatterns: mediaPatterns(),
    icons,
  });
  browser.menus.create({ id: MENU.TAB, title: "Send tab to ไทยDM", contexts: ["tab"], icons });
}

browser.menus.onClicked.addListener(async (info, tab) => {
  let payload = null;
  switch (info.menuItemId) {
    case MENU.LINK:
      payload = { url: info.linkUrl, referrer: info.pageUrl };
      break;
    case MENU.MEDIA:
      // Streaming sites use blob: sources — fall back to the page URL so yt-dlp can resolve it.
      payload = isHttpUrl(info.srcUrl) && !isMediaUrl(info.pageUrl)
        ? { url: info.srcUrl, referrer: info.pageUrl, is_media: false }
        : { url: info.pageUrl, referrer: info.pageUrl, is_media: true };
      break;
    case MENU.PAGE:
      payload = { url: info.frameUrl || info.pageUrl, referrer: info.pageUrl, is_media: true };
      break;
    case MENU.TAB:
      payload = { url: tab?.url, referrer: tab?.url };
      break;
    default:
      return;
  }
  if (!isHttpUrl(payload?.url)) {
    notify("This item doesn't have an http(s) address ไทยDM can download.");
    return;
  }
  const result = await sendToBridge(payload);
  if (!result.ok) notify(result.message, "ไทยDM — not sent");
});

// ---------------------------------------------------------------------------
// Toolbar badge & keyboard shortcuts
// ---------------------------------------------------------------------------

async function updateBadge(settings) {
  settings = settings || (await getSettings());
  await browser.action.setBadgeBackgroundColor({ color: "#64748b" });
  await browser.action.setBadgeText({ text: settings.captureEnabled ? "" : "OFF" });
  await browser.action.setTitle({
    title: settings.captureEnabled ? "ไทยDM — capture on" : "ไทยDM — capture paused",
  });
}

async function grabActiveTab() {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (!tab || !isHttpUrl(tab.url)) {
    return { ok: false, offline: false, message: "This tab doesn't have an http(s) address." };
  }
  return sendToBridge({ url: tab.url, referrer: tab.url, is_media: isMediaUrl(tab.url) ? true : undefined });
}

browser.commands.onCommand.addListener(async (command) => {
  if (command === "send-tab") {
    const res = await grabActiveTab();
    notify(res.message, res.ok ? "ไทยDM" : "ไทยDM — not sent");
  } else if (command === "toggle-capture") {
    const s = await getSettings();
    const next = await saveSettings({ captureEnabled: !s.captureEnabled });
    notify(next.captureEnabled ? "Download capture turned on." : "Download capture paused.");
  }
});

browser.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && ("captureEnabled" in changes || "bridgePort" in changes)) {
    if ("bridgePort" in changes) healthCache.at = 0;
    updateBadge();
  }
});

// ---------------------------------------------------------------------------
// Lifecycle & messaging
// ---------------------------------------------------------------------------

browser.runtime.onInstalled.addListener(async ({ reason }) => {
  await saveSettings({}); // write defaults for any missing keys
  await createMenus();
  await updateBadge();
  if (reason === "install") {
    const granted = await browser.permissions.contains({ origins: ["<all_urls>"] });
    if (!granted) browser.runtime.openOptionsPage();
  }
});

browser.runtime.onStartup.addListener(async () => {
  await createMenus();
  await updateBadge();
});

browser.runtime.onMessage.addListener((message, sender) => {
  switch (message?.type) {
    case "CHECK_HEALTH":
      return pingBridge({ force: true });
    case "GET_SETTINGS":
      return getSettings();
    case "SAVE_SETTINGS":
      return saveSettings(message.settings);
    case "GRAB_TAB":
      return grabActiveTab();
    case "SEND_URL": {
      const url = message.payload?.url || sender?.tab?.url;
      if (!isHttpUrl(url)) return Promise.resolve({ ok: false, message: "No valid http(s) URL found." });
      return sendToBridge({ ...message.payload, url, referrer: message.payload?.referrer || sender?.tab?.url });
    }
    default:
      return undefined;
  }
});
