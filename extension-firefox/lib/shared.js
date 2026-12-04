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
      "zip", "rar", "7z", "tar", "gz", "iso",
      "exe", "msi", "dmg", "pkg", "apk", "deb", "rpm", "appimage",
      "mp4", "mkv", "webm", "mov", "avi",
      "mp3", "flac", "wav", "m4a",
      "pdf",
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
    "x.com", "twitter.com", "vimeo.com", "dailymotion.com", "bilibili.com",
  ]);

  function hostMatches(host, domain) {
    host = String(host || "").toLowerCase();
    domain = String(domain || "").toLowerCase().replace(/^\*?\.?/, "");
    return Boolean(domain) && (host === domain || host.endsWith(`.${domain}`));
  }

  function isHttpUrl(url) {
    return typeof url === "string" && /^https?:\/\//i.test(url);
  }

  function isMediaUrl(url) {
    if (!isHttpUrl(url)) return false;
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
    isMediaUrl,
    normalizeList,
    sanitize,
    getSettings,
    saveSettings,
    bridgeBase,
    send,
  });
})();
