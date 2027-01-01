/**
 * ไทยDM (ThaiDM) Cross-Browser Background Script (Chrome, Edge, Brave, Firefox MV3)
 * - Universal network media sniffer (HLS .m3u8, DASH .mpd, Video, Audio) across all websites
 * - All localhost bridge requests run from here to bypass page CSP and Brave Shields
 */

const ext = globalThis.browser ?? globalThis.chrome;

const BRIDGE_BASE = "http://127.0.0.1:17890";
const HEALTH_TIMEOUT_MS = 500;
const ADD_TIMEOUT_MS = 4000;
const PROBE_TIMEOUT_MS = 20000;
const CONTEXT_MENU_ID = "thaidm-download-item";
const SIZE_THRESHOLD_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_MEDIA_PER_TAB = 25;

const INTERCEPT_EXTENSIONS = [
  // Video
  ".3gp", ".asf", ".avi", ".f4v", ".flv", ".m4v", ".mkv", ".mov", ".mp4",
  ".mpe", ".mpeg", ".mpg", ".ogv", ".qt", ".rm", ".rmvb", ".ts", ".webm", ".wmv",
  // Audio
  ".aac", ".aif", ".flac", ".m4a", ".mp3", ".mpa", ".ogg", ".opus", ".ra", ".wav", ".wma",
  // Compressed & Archive (r0* and r1* split RAR volumes also matched via regex)
  ".7z", ".ace", ".arj", ".bz2", ".gz", ".gzip", ".lzh", ".rar", ".sea", ".sit", ".sitx", ".tar", ".z", ".zip",
  // Programs & Disk Images
  ".apk", ".appimage", ".bin", ".deb", ".dmg", ".exe", ".img", ".iso", ".msi", ".msu", ".pkg", ".rpm",
  // Documents, Torrents & Images
  ".pdf", ".plj", ".pps", ".ppt", ".pptx", ".tif", ".tiff", ".jpg", ".jpeg", ".png", ".gif", ".bmp", ".torrent",
];

const MEDIA_HOSTS = [
  "youtube.com",
  "youtu.be",
  "music.youtube.com",
  "tiktok.com",
  "facebook.com",
  "fb.watch",
  "instagram.com",
  "x.com",
  "twitter.com",
  "vimeo.com",
  "dailymotion.com",
  "dai.ly",
  "bilibili.com",
  "b23.tv",
  "twitch.tv",
  "kick.com",
  "rumble.com",
  "odysee.com",
  "soundcloud.com",
  "bandcamp.com",
  "mixcloud.com",
  "reddit.com",
  "v.redd.it",
  "pinterest.com",
  "linkedin.com",
  "threads.net",
  "nicovideo.jp",
  "crunchyroll.com",
  "loom.com",
  "wistia.com",
  "streamable.com",
  "ok.ru",
  "vk.com",
  "vkvideo.ru",
  "rutube.ru",
  "ted.com",
  "archive.org",
  "coub.com",
];

// Per-tab detected media registry: tabId -> Map<url, MediaEntry>
const tabMediaMap = new Map();

function storageGet(defaults) {
  return new Promise((resolve) => {
    try {
      const maybePromise = ext.storage.local.get(defaults, (res) => {
        if (ext.runtime?.lastError) {
          resolve({ ...defaults });
        } else {
          resolve(res ?? { ...defaults });
        }
      });
      if (maybePromise && typeof maybePromise.then === "function") {
        maybePromise.then((res) => resolve(res ?? { ...defaults })).catch(() => resolve({ ...defaults }));
      }
    } catch {
      resolve({ ...defaults });
    }
  });
}

function storageSet(values) {
  return new Promise((resolve) => {
    try {
      const maybePromise = ext.storage.local.set(values, () => resolve());
      if (maybePromise && typeof maybePromise.then === "function") {
        maybePromise.then(() => resolve()).catch(() => resolve());
      }
    } catch {
      resolve();
    }
  });
}

function queryActiveTab() {
  return new Promise((resolve) => {
    try {
      const maybePromise = ext.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        resolve(Array.isArray(tabs) ? tabs[0] ?? null : null);
      });
      if (maybePromise && typeof maybePromise.then === "function") {
        maybePromise.then((tabs) => resolve(Array.isArray(tabs) ? tabs[0] ?? null : null)).catch(() => resolve(null));
      }
    } catch {
      resolve(null);
    }
  });
}

function cancelAndEraseDownload(downloadId) {
  try {
    const cancelRes = ext.downloads.cancel(downloadId);
    if (cancelRes && typeof cancelRes.catch === "function") {
      cancelRes.catch(() => {});
    }
  } catch {
    // Ignore if already canceled
  }
  try {
    const eraseRes = ext.downloads.erase({ id: downloadId });
    if (eraseRes && typeof eraseRes.catch === "function") {
      eraseRes.catch(() => {});
    }
  } catch {
    // Ignore erase errors
  }
}

function isHttpUrl(url) {
  return typeof url === "string" && (url.startsWith("http://") || url.startsWith("https://"));
}

function isMagnetUrl(url) {
  return typeof url === "string" && url.trim().toLowerCase().startsWith("magnet:?");
}

function isDownloadableUrl(url) {
  return isHttpUrl(url) || isMagnetUrl(url);
}

function isStreamManifestUrl(url) {
  if (!isHttpUrl(url)) return false;
  const lower = url.toLowerCase();
  const pathPart = lower.split("?")[0];
  return (
    pathPart.endsWith(".m3u8") ||
    pathPart.endsWith(".mpd") ||
    pathPart.endsWith(".f4m") ||
    pathPart.includes("/manifest.mpd") ||
    pathPart.includes(".ism/manifest") ||
    lower.includes("format=m3u8") ||
    lower.includes("type=m3u8")
  );
}

function isMediaUrl(url) {
  if (!isHttpUrl(url)) return false;
  if (isStreamManifestUrl(url)) return true;
  try {
    const host = new URL(url).hostname.toLowerCase();
    return MEDIA_HOSTS.some((domain) => host === domain || host.endsWith(`.${domain}`));
  } catch {
    return false;
  }
}

function extractBaseFilename(rawPath) {
  if (!rawPath || typeof rawPath !== "string") return undefined;
  const normalized = rawPath.replace(/\\/g, "/");
  const parts = normalized.split("/").filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : undefined;
}

function getHeader(headers, name) {
  if (!Array.isArray(headers)) return "";
  const lower = name.toLowerCase();
  const found = headers.find((h) => h.name && h.name.toLowerCase() === lower);
  return found ? String(found.value || "") : "";
}

function formatSizeShort(bytes) {
  if (!bytes || bytes <= 0) return "";
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

function isSegmentOrNoiseUrl(url) {
  const lower = url.toLowerCase();
  const pathPart = lower.split("?")[0];
  if (
    pathPart.endsWith(".ts") ||
    pathPart.endsWith(".m4s") ||
    pathPart.endsWith(".cmfv") ||
    pathPart.endsWith(".cmfa") ||
    pathPart.endsWith(".vtt") ||
    pathPart.endsWith(".srt") ||
    pathPart.endsWith(".key") ||
    pathPart.endsWith(".jpg") ||
    pathPart.endsWith(".jpeg") ||
    pathPart.endsWith(".png") ||
    pathPart.endsWith(".webp") ||
    pathPart.endsWith(".gif") ||
    pathPart.endsWith(".svg") ||
    pathPart.endsWith(".css") ||
    pathPart.endsWith(".js")
  ) {
    return true;
  }
  // Ignore YouTube/GoogleVideo/MSE raw chunk requests (yt-dlp handles the page URL much better)
  if (
    lower.includes("googlevideo.com/videoplayback") ||
    /[?&](range|sq|rn|rbuf|bytestart|byteend)=/.test(lower) ||
    /\/(seg|chunk|frag|segment|part)[-_]?\d+/i.test(pathPart) ||
    /\/init\.(mp4|m4s)/i.test(pathPart)
  ) {
    return true;
  }
  return false;
}

function classifyMediaResponse(details) {
  const url = details.url;
  if (!isHttpUrl(url)) return null;
  if (url.startsWith(BRIDGE_BASE)) return null;
  if (isSegmentOrNoiseUrl(url)) return null;

  const mime = getHeader(details.responseHeaders, "content-type").split(";")[0].trim().toLowerCase();
  const contentLength = Number.parseInt(getHeader(details.responseHeaders, "content-length"), 10);
  const size = Number.isFinite(contentLength) && contentLength > 0 ? contentLength : 0;

  let pathname = "";
  let filename = "";
  try {
    const parsed = new URL(url);
    pathname = parsed.pathname.toLowerCase();
    const parts = parsed.pathname.split("/").filter(Boolean);
    filename = parts.length ? decodeURIComponent(parts[parts.length - 1]) : "";
  } catch {
    pathname = url.toLowerCase();
  }

  // 1. HLS Manifest (.m3u8)
  if (
    pathname.endsWith(".m3u8") ||
    mime === "application/vnd.apple.mpegurl" ||
    mime === "application/x-mpegurl" ||
    mime === "audio/mpegurl" ||
    mime === "audio/x-mpegurl"
  ) {
    const isMaster = /master|index|playlist|manifest/i.test(pathname);
    return {
      url,
      kind: "hls",
      badge: "HLS",
      label: filename || (isMaster ? "HLS Master Stream (.m3u8)" : "HLS Video Stream (.m3u8)"),
      mime: mime || "application/vnd.apple.mpegurl",
      size,
      priority: isMaster ? 100 : 90,
      is_media: true,
    };
  }

  // 2. DASH Manifest (.mpd)
  if (pathname.endsWith(".mpd") || mime === "application/dash+xml") {
    return {
      url,
      kind: "dash",
      badge: "DASH",
      label: filename || "DASH Video Stream (.mpd)",
      mime: mime || "application/dash+xml",
      size,
      priority: 95,
      is_media: true,
    };
  }

  // 3. Direct Video stream
  const isVideoExt = /\.(3gp|asf|avi|f4v|flv|m4v|mkv|mov|mp4|mpe|mpeg|mpg|ogv|qt|rm|rmvb|webm|wmv)$/.test(pathname);
  const isVideoMime = mime.startsWith("video/") && mime !== "video/mp2t";
  if (isVideoMime || isVideoExt) {
    // Skip tiny UI animation clips (< 150 KB when size is known)
    if (size > 0 && size < 150 * 1024) return null;
    const extMatch = pathname.match(/\.([a-z0-9]{2,5})$/);
    const ext = extMatch ? extMatch[1].toUpperCase() : mime.split("/")[1]?.toUpperCase() || "VIDEO";
    return {
      url,
      kind: "video",
      badge: ext.slice(0, 5),
      label: filename || `Video Stream (${ext})`,
      mime: mime || "video/mp4",
      size,
      priority: size > 0 ? 70 + Math.min(20, Math.floor(size / (5 * 1024 * 1024))) : 70,
      is_media: false,
    };
  }

  // 4. Direct Audio stream
  const isAudioExt = /\.(aac|aif|flac|m4a|mp3|mpa|ogg|opus|ra|wav|wma)$/.test(pathname);
  const isAudioMime = mime.startsWith("audio/");
  if (isAudioMime || isAudioExt) {
    // Skip tiny notification/click sounds (< 40 KB when size is known)
    if (size > 0 && size < 40 * 1024) return null;
    const extMatch = pathname.match(/\.([a-z0-9]{2,5})$/);
    const ext = extMatch ? extMatch[1].toUpperCase() : "AUDIO";
    return {
      url,
      kind: "audio",
      badge: ext.slice(0, 5),
      label: filename || `Audio Stream (${ext})`,
      mime: mime || "audio/mpeg",
      size,
      priority: 60,
      is_media: false,
    };
  }

  return null;
}

function getTabMediaList(tabId) {
  const map = tabMediaMap.get(tabId);
  if (!map) return [];
  return Array.from(map.values()).sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    return b.detectedAt - a.detectedAt;
  });
}

function notifyTabMediaUpdated(tabId) {
  if (typeof tabId !== "number" || tabId < 0) return;
  const items = getTabMediaList(tabId);
  try {
    const maybePromise = ext.tabs.sendMessage(tabId, { type: "MEDIA_DETECTED", items }, () => {
      void ext.runtime?.lastError;
    });
    if (maybePromise && typeof maybePromise.catch === "function") {
      maybePromise.catch(() => {});
    }
  } catch {
    // Tab may not have content script ready
  }
}

// Passive network media sniffer across ALL websites (works on Chrome, Edge, Brave & Firefox MV3)
if (ext.webRequest?.onHeadersReceived) {
  ext.webRequest.onHeadersReceived.addListener(
    (details) => {
      if (details.tabId < 0) return;
      if (details.statusCode < 200 || details.statusCode >= 300) return;
      const entry = classifyMediaResponse(details);
      if (!entry) return;

      let map = tabMediaMap.get(details.tabId);
      if (!map) {
        map = new Map();
        tabMediaMap.set(details.tabId, map);
      }

      const existing = map.get(entry.url);
      map.set(entry.url, {
        ...entry,
        sizeText: formatSizeShort(entry.size),
        referrer: details.initiator || details.documentUrl || undefined,
        detectedAt: existing ? existing.detectedAt : Date.now(),
      });

      if (map.size > MAX_MEDIA_PER_TAB) {
        const sorted = getTabMediaList(details.tabId).slice(0, MAX_MEDIA_PER_TAB);
        tabMediaMap.set(details.tabId, new Map(sorted.map((item) => [item.url, item])));
      }

      notifyTabMediaUpdated(details.tabId);
    },
    { urls: ["http://*/*", "https://*/*"] },
    ["responseHeaders"]
  );
}

if (ext.tabs?.onRemoved) {
  ext.tabs.onRemoved.addListener((tabId) => {
    tabMediaMap.delete(tabId);
  });
}

if (ext.tabs?.onUpdated) {
  ext.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (changeInfo.url) {
      tabMediaMap.delete(tabId);
    }
  });
}

function matchesInterceptCriteria(downloadItem) {
  const url = (downloadItem.finalUrl || downloadItem.url || "").toLowerCase();
  const filename = (downloadItem.filename || "").toLowerCase();

  let pathname = "";
  try {
    pathname = new URL(url).pathname.toLowerCase();
  } catch {
    pathname = url;
  }

  const extMatch =
    INTERCEPT_EXTENSIONS.some(
      (suffix) => pathname.endsWith(suffix) || filename.endsWith(suffix)
    ) ||
    /\.r[01]\d*$/.test(pathname) ||
    /\.r[01]\d*$/.test(filename);
  if (extMatch) return true;

  if (typeof downloadItem.totalBytes === "number" && downloadItem.totalBytes >= SIZE_THRESHOLD_BYTES) {
    return true;
  }

  return false;
}

async function pingBridge(timeoutMs = HEALTH_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(`${BRIDGE_BASE}/health`, {
      method: "GET",
      signal: controller.signal,
      cache: "no-store",
    });
    if (!resp.ok) {
      return { online: false, info: null };
    }
    const info = await resp.json();
    return { online: info?.status === "ok", info };
  } catch {
    return { online: false, info: null };
  } finally {
    clearTimeout(timer);
  }
}

async function getCookiesHeader(url) {
  if (!ext.cookies?.getAll || !isHttpUrl(url)) return undefined;
  return new Promise((resolve) => {
    try {
      const maybePromise = ext.cookies.getAll({ url }, (list) => {
        if (ext.runtime?.lastError || !Array.isArray(list) || list.length === 0) {
          resolve(undefined);
        } else {
          resolve(list.map((c) => `${c.name}=${c.value}`).join("; "));
        }
      });
      if (maybePromise && typeof maybePromise.then === "function") {
        maybePromise
          .then((list) =>
            resolve(
              Array.isArray(list) && list.length > 0
                ? list.map((c) => `${c.name}=${c.value}`).join("; ")
                : undefined
            )
          )
          .catch(() => resolve(undefined));
      }
    } catch {
      resolve(undefined);
    }
  });
}

async function probeBridge(payload) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    const cookies =
      payload.cookies ??
      (await getCookiesHeader(payload.url)) ??
      (payload.referrer ? await getCookiesHeader(payload.referrer) : undefined);

    const resp = await fetch(`${BRIDGE_BASE}/probe`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        url: payload.url,
        referrer: payload.referrer || undefined,
        user_agent: payload.user_agent || globalThis.navigator?.userAgent || undefined,
        cookies: cookies || undefined,
      }),
      signal: controller.signal,
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data.ok) {
      return {
        ok: false,
        offline: false,
        message: data.message || `Probe failed (HTTP ${resp.status})`,
      };
    }
    return { ok: true, offline: false, result: data.result };
  } catch {
    return {
      ok: false,
      offline: true,
      message: "ไทยDM desktop app is offline.",
    };
  } finally {
    clearTimeout(timer);
  }
}

async function sendToBridge(payload) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ADD_TIMEOUT_MS);
  try {
    const cookies =
      payload.cookies ??
      (await getCookiesHeader(payload.url)) ??
      (payload.referrer ? await getCookiesHeader(payload.referrer) : undefined);

    const body = {
      url: payload.url,
      filename: payload.filename || undefined,
      referrer: payload.referrer || undefined,
      user_agent: payload.user_agent || globalThis.navigator?.userAgent || undefined,
      cookies: cookies || undefined,
      is_media: typeof payload.is_media === "boolean" ? payload.is_media : isMediaUrl(payload.url),
      auto_start: typeof payload.auto_start === "boolean" ? payload.auto_start : undefined,
      format_selector: payload.format_selector || undefined,
      audio_only: typeof payload.audio_only === "boolean" ? payload.audio_only : undefined,
      output_format: payload.output_format || undefined,
      audio_quality: payload.audio_quality || undefined,
      embed_subtitles: typeof payload.embed_subtitles === "boolean" ? payload.embed_subtitles : undefined,
    };

    const resp = await fetch(`${BRIDGE_BASE}/add`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || data.accepted === false) {
      return {
        ok: false,
        offline: false,
        message: data.message || `Bridge returned HTTP ${resp.status}`,
      };
    }
    return {
      ok: true,
      offline: false,
      message: data.message || "Sent to ไทยDM.",
      autoStarted: Boolean(data.auto_started),
    };
  } catch {
    return {
      ok: false,
      offline: true,
      message: "ไทยDM desktop app is offline.",
    };
  } finally {
    clearTimeout(timer);
  }
}

// Register right-click context menu for links, videos, audio, and any page
function ensureContextMenus() {
  if (!ext.contextMenus) return;
  try {
    const createMenu = () => {
      try {
        ext.contextMenus.create({
          id: CONTEXT_MENU_ID,
          title: "Download with ไทยDM",
          contexts: ["link", "video", "audio", "page"],
        });
      } catch {
        // Ignore duplicate menu ID races
      }
    };
    const removeAllRes = ext.contextMenus.removeAll(createMenu);
    if (removeAllRes && typeof removeAllRes.then === "function") {
      removeAllRes.then(createMenu).catch(() => {});
    }
  } catch {
    // Ignore context menu setup errors
  }
}

ext.runtime.onInstalled.addListener(async () => {
  const existing = await storageGet({ interceptEnabled: null });
  if (existing.interceptEnabled === null) {
    await storageSet({ interceptEnabled: true });
  }
  ensureContextMenus();
});

if (ext.runtime.onStartup) {
  ext.runtime.onStartup.addListener(() => {
    ensureContextMenus();
  });
}

ensureContextMenus();

if (ext.contextMenus?.onClicked) {
  ext.contextMenus.onClicked.addListener(async (info, tab) => {
    if (info.menuItemId !== CONTEXT_MENU_ID) return;
    const rawTarget = info.linkUrl || info.srcUrl || info.pageUrl || tab?.url;
    const targetUrl = isDownloadableUrl(rawTarget) ? rawTarget : tab?.url;
    if (!isDownloadableUrl(targetUrl)) return;

    const isTorrent = isMagnetUrl(targetUrl) || targetUrl.toLowerCase().split(/[?#]/)[0].endsWith(".torrent");
    const isMedia =
      !isTorrent &&
      (info.mediaType === "video" ||
        info.mediaType === "audio" ||
        (!info.linkUrl && !info.srcUrl) ||
        isMediaUrl(targetUrl));
    await sendToBridge({
      url: targetUrl,
      referrer: info.pageUrl || tab?.url,
      is_media: isMedia,
    });
  });
}

// Browser download interception with safe offline fallback
if (ext.downloads?.onCreated) {
  ext.downloads.onCreated.addListener(async (downloadItem) => {
    const url = downloadItem.finalUrl || downloadItem.url;
    if (!isHttpUrl(url)) return;

    const settings = await storageGet({ interceptEnabled: true });
    if (!settings.interceptEnabled) return;

    if (!matchesInterceptCriteria(downloadItem)) return;

    const health = await pingBridge(HEALTH_TIMEOUT_MS);
    if (!health.online) return;

    const result = await sendToBridge({
      url,
      filename: extractBaseFilename(downloadItem.filename),
      referrer: downloadItem.referrer,
      is_media: isMediaUrl(url),
    });

    if (result.ok) {
      cancelAndEraseDownload(downloadItem.id);
    }
  });
}

// Unified message handler for popup.js and content.js
ext.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const handle = async () => {
    switch (message?.type) {
      case "CHECK_HEALTH": {
        return await pingBridge(HEALTH_TIMEOUT_MS);
      }
      case "GET_SETTINGS": {
        const settings = await storageGet({ interceptEnabled: true });
        return { interceptEnabled: Boolean(settings.interceptEnabled) };
      }
      case "SET_SETTINGS": {
        const next = { interceptEnabled: Boolean(message.interceptEnabled) };
        await storageSet(next);
        return next;
      }
      case "GET_TAB_MEDIA": {
        const tabId = sender?.tab?.id ?? (await queryActiveTab())?.id;
        return { ok: true, items: typeof tabId === "number" ? getTabMediaList(tabId) : [] };
      }
      case "PROBE_MEDIA": {
        const url = message.payload?.url || sender?.tab?.url;
        if (!isHttpUrl(url)) {
          return { ok: false, offline: false, message: "No valid http(s) URL found." };
        }
        return await probeBridge({
          url,
          referrer: message.payload?.referrer || sender?.tab?.url,
        });
      }
      case "SEND_TO_THAIDM": {
        const url = message.payload?.url || sender?.tab?.url;
        if (!isDownloadableUrl(url)) {
          return { ok: false, offline: false, message: "No valid http(s) or magnet URL found." };
        }
        return await sendToBridge({
          ...message.payload,
          url,
          referrer: message.payload?.referrer || sender?.tab?.url,
        });
      }
      case "GRAB_CURRENT_TAB": {
        const tab = await queryActiveTab();
        if (!tab || !isHttpUrl(tab.url)) {
          return { ok: false, offline: false, message: "Active tab does not have an http(s) URL." };
        }
        return await sendToBridge({
          url: tab.url,
          referrer: tab.url,
          is_media: true,
        });
      }
      default:
        return { ok: false, message: "Unknown message type." };
    }
  };

  handle()
    .then((res) => sendResponse(res))
    .catch((err) => sendResponse({ ok: false, message: String(err) }));

  return true;
});
