/**
 * ไทยDM for Firefox — shared settings & helpers.
 * Loaded by the background event page, popup, options page and content script.
 * Exposes a single global: `ThaiDM`.
 */
(() => {
  "use strict";

  const DEFAULT_SETTINGS = Object.freeze({
    // Bridge
    bridgePort: 17890,
    // Capture
    captureEnabled: true,
    captureExtensions: [
      // Video
      "3gp", "asf", "avi", "f4v", "flv", "m4v", "mkv", "mov", "mp4",
      "mpe", "mpeg", "mpg", "ogv", "qt", "rm", "rmvb", "ts", "webm", "wmv",
      // Audio
      "aac", "aif", "flac", "m4a", "mp3", "mpa", "ogg", "opus", "ra", "wav", "wma",
      // Compressed & Archive
      "7z", "ace", "arj", "bz2", "gz", "gzip", "lzh", "rar", "sea", "sit", "sitx", "tar", "z", "zip",
      // Programs & Disk Images
      "apk", "appimage", "bin", "deb", "dmg", "exe", "img", "iso", "msi", "msu", "pkg", "rpm",
      // Documents, Torrents & Images
      "pdf", "plj", "pps", "ppt", "pptx", "tif", "tiff", "jpg", "jpeg", "png", "gif", "bmp", "torrent",
    ],
    minSizeKB: 0, // files matching an extension must be at least this big
    largeFileMB: 5, // any other attachment/binary at least this big is captured
    skipPrivate: false,
    excludedHosts: [],
    // Behaviour
    autoStart: "app", // "app" (use ไทยDM setting) | "always" | "never"
    notify: true,
    showPill: true,
  });

  const MEDIA_HOSTS = Object.freeze([
    "youtube.com", "youtu.be", "music.youtube.com",
    "tiktok.com", "facebook.com", "fb.watch", "instagram.com",
    "x.com", "twitter.com", "vimeo.com", "dailymotion.com", "dai.ly",
    "bilibili.com", "b23.tv", "twitch.tv", "kick.com", "rumble.com",
    "odysee.com", "soundcloud.com", "bandcamp.com", "mixcloud.com",
    "reddit.com", "v.redd.it", "pinterest.com", "linkedin.com",
    "threads.net", "nicovideo.jp", "crunchyroll.com", "loom.com",
    "wistia.com", "streamable.com", "ok.ru", "vk.com", "vkvideo.ru",
    "rutube.ru", "ted.com", "archive.org", "coub.com",
  ]);

  function hostMatches(host, domain) {
    host = String(host || "").toLowerCase();
    domain = String(domain || "").toLowerCase().replace(/^\*?\.?/, "");
    return Boolean(domain) && (host === domain || host.endsWith(`.${domain}`));
  }

  function isHttpUrl(url) {
    return typeof url === "string" && /^https?:\/\//i.test(url);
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
      const host = new URL(url).hostname;
      return MEDIA_HOSTS.some((d) => hostMatches(host, d));
    } catch {
      return false;
    }
  }

  function normalizeList(value) {
    const arr = Array.isArray(value) ? value : String(value || "").split(/[\s,;]+/);
    return [...new Set(arr.map((s) => String(s).trim().toLowerCase().replace(/^\./, "")).filter(Boolean))];
  }

  function sanitize(raw) {
    const s = { ...DEFAULT_SETTINGS, ...(raw || {}) };
    const port = Number.parseInt(s.bridgePort, 10);
    s.bridgePort = Number.isFinite(port) && port >= 1024 && port <= 65535 ? port : DEFAULT_SETTINGS.bridgePort;
    s.captureEnabled = Boolean(s.captureEnabled);
    s.captureExtensions = normalizeList(s.captureExtensions);
    s.minSizeKB = Math.max(0, Number(s.minSizeKB) || 0);
    s.largeFileMB = Math.max(0, Number(s.largeFileMB) || 0);
    s.skipPrivate = Boolean(s.skipPrivate);
    s.excludedHosts = normalizeList(s.excludedHosts);
    s.autoStart = ["app", "always", "never"].includes(s.autoStart) ? s.autoStart : "app";
    s.notify = Boolean(s.notify);
    s.showPill = Boolean(s.showPill);
    return s;
  }

  async function getSettings() {
    try {
      const stored = await browser.storage.local.get(Object.keys(DEFAULT_SETTINGS));
      return sanitize(stored);
    } catch {
      return sanitize({});
    }
  }

  async function saveSettings(partial) {
    const next = sanitize({ ...(await getSettings()), ...(partial || {}) });
    await browser.storage.local.set(next);
    return next;
  }

  function bridgeBase(settings) {
    return `http://127.0.0.1:${settings?.bridgePort ?? DEFAULT_SETTINGS.bridgePort}`;
  }

  /** Thin wrapper so UI pages can talk to the background page. */
  async function send(type, payload = {}) {
    try {
      return await browser.runtime.sendMessage({ type, ...payload });
    } catch (err) {
      return { ok: false, offline: true, message: String(err?.message || err) };
    }
  }

  globalThis.ThaiDM = Object.freeze({
    DEFAULT_SETTINGS,
    MEDIA_HOSTS,
    hostMatches,
    isHttpUrl,
    isMagnetUrl,
    isDownloadableUrl,
    isStreamManifestUrl,
    isMediaUrl,
    normalizeList,
    sanitize,
    getSettings,
    saveSettings,
    bridgeBase,
    send,
  });
})();
