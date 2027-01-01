/**
 * ไทยDM for Firefox — Universal Floating Media Grabber & 1-Click Format Picker.
 * Detects multimedia on ANY website (streaming platforms, HLS .m3u8, DASH .mpd, HTML5 <video>/<audio>, embeds).
 * Shows available format count; clicking opens all formats so 1 click immediately starts the download.
 */
(() => {
  "use strict";
  if (window.top !== window) return;
  if (globalThis.__thaidmGrabberLoaded) return;
  globalThis.__thaidmGrabberLoaded = true;

  const { send, getSettings, isHttpUrl, hostMatches, MEDIA_HOSTS } = globalThis.ThaiDM;
  const HOST_ID = "thaidm-floating-grabber-host";
  const SVG_NS = "http://www.w3.org/2000/svg";

  const EMBED_PLAYER_PATTERNS = [
    /youtube\.com\/embed\//i,
    /player\.vimeo\.com\//i,
    /dailymotion\.com\/embed\//i,
    /player\.twitch\.tv\//i,
    /player\.kick\.com\//i,
    /player\.bilibili\.com\//i,
    /rumble\.com\/embed\//i,
    /streamable\.com\/e\//i,
    /loom\.com\/embed\//i,
    /fast\.wistia\./i,
    /vk\.com\/video_ext\.php/i,
    /ok\.ru\/videoembed\//i,
    /jwplayer|videojs|embed|player/i,
  ];

  const DEFAULT_FORMATS = [
    {
      id: "best-mp4",
      tag: "4K MAX",
      label: "Best Quality up to 4K (MP4)",
      formatSelector:
        "bestvideo[height<=2160][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=2160]+bestaudio/best[height<=2160][ext=mp4]/best[height<=2160]/best",
      outputFormat: "mp4",
      audioOnly: false,
    },
    {
      id: "best-mkv",
      tag: "MKV",
      label: "Best Quality up to 4K (MKV)",
      formatSelector: "bestvideo[height<=2160]+bestaudio/best[height<=2160]/best",
      outputFormat: "mkv",
      audioOnly: false,
    },
    {
      id: "best-webm",
      tag: "WEBM",
      label: "Best Quality up to 4K (WebM)",
      formatSelector:
        "bestvideo[height<=2160][ext=webm]+bestaudio[ext=webm]/bestvideo[height<=2160]+bestaudio/best[height<=2160]/best",
      outputFormat: "webm",
      audioOnly: false,
    },
    {
      id: "mp4-2160p",
      tag: "4K",
      label: "4K 2160p (MP4)",
      formatSelector:
        "bestvideo[height<=2160][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=2160]+bestaudio/best[height<=2160]/best",
      outputFormat: "mp4",
      audioOnly: false,
    },
    {
      id: "mp4-1440p",
      tag: "2K",
      label: "2K 1440p (MP4)",
      formatSelector:
        "bestvideo[height<=1440][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=1440]+bestaudio/best[height<=1440]/best",
      outputFormat: "mp4",
      audioOnly: false,
    },
    {
      id: "mp4-1080p",
      tag: "1080p",
      label: "Full HD 1080p (MP4)",
      formatSelector:
        "bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=1080]+bestaudio/best[height<=1080]/best",
      outputFormat: "mp4",
      audioOnly: false,
    },
    {
      id: "mp4-720p",
      tag: "720p",
      label: "HD 720p (MP4)",
      formatSelector:
        "bestvideo[height<=720][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=720]+bestaudio/best[height<=720]/best",
      outputFormat: "mp4",
      audioOnly: false,
    },
    {
      id: "mp4-480p",
      tag: "480p",
      label: "SD 480p (MP4)",
      formatSelector:
        "bestvideo[height<=480][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=480]+bestaudio/best[height<=480]/best",
      outputFormat: "mp4",
      audioOnly: false,
    },
    {
      id: "mp4-360p",
      tag: "360p",
      label: "Low 360p (MP4)",
      formatSelector:
        "bestvideo[height<=360][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=360]+bestaudio/best[height<=360]/best",
      outputFormat: "mp4",
      audioOnly: false,
    },
    {
      id: "audio-mp3-320",
      tag: "MP3",
      label: "Audio — MP3 (320kbps High)",
      formatSelector: "bestaudio/best",
      outputFormat: "mp3",
      audioQuality: "320K",
      audioOnly: true,
    },
    {
      id: "audio-mp3",
      tag: "MP3",
      label: "Audio — MP3 (192kbps Standard)",
      formatSelector: "bestaudio/best",
      outputFormat: "mp3",
      audioQuality: "192K",
      audioOnly: true,
    },
    {
      id: "audio-mp3-128",
      tag: "MP3",
      label: "Audio — MP3 (128kbps Compact)",
      formatSelector: "bestaudio/best",
      outputFormat: "mp3",
      audioQuality: "128K",
      audioOnly: true,
    },
    {
      id: "audio-m4a",
      tag: "M4A",
      label: "Audio — M4A (AAC)",
      formatSelector: "bestaudio[ext=m4a]/bestaudio/best",
      outputFormat: "m4a",
      audioQuality: "0",
      audioOnly: true,
    },
    {
      id: "audio-flac",
      tag: "FLAC",
      label: "Audio — FLAC (Lossless)",
      formatSelector: "bestaudio/best",
      outputFormat: "flac",
      audioQuality: "0",
      audioOnly: true,
    },
    {
      id: "audio-wav",
      tag: "WAV",
      label: "Audio — WAV (Uncompressed)",
      formatSelector: "bestaudio/best",
      outputFormat: "wav",
      audioQuality: "0",
      audioOnly: true,
    },
    {
      id: "audio-opus",
      tag: "OPUS",
      label: "Audio — Opus",
      formatSelector: "bestaudio/best",
      outputFormat: "opus",
      audioQuality: "0",
      audioOnly: true,
    },
    {
      id: "direct-original",
      tag: "ORIG",
      label: "Original Stream / Direct File",
      formatSelector: null,
      outputFormat: null,
      audioOnly: false,
      directOriginal: true,
    },
  ];

  let enabled = true;
  let dismissedForUrl = null;
  let lastUrl = location.href;
  let dragged = null;
  let hostEl = null;
  let rafId = null;
  let panelOpen = false;
  let sniffedMedia = [];
  let probedData = null;
  let probedForUrl = null;
  let probingNow = false;
  let selectedSourceUrl = null;
  let includeSubtitles = false;
  let uiRefs = null;

  const STYLE = `
    :host { all: initial; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Noto Sans Thai", sans-serif; }
    * { box-sizing: border-box; }
    .wrap { display: flex; flex-direction: column; align-items: flex-end; gap: 6px; }
    .pill {
      display: inline-flex; align-items: center; gap: 7px;
      padding: 6px 9px 6px 11px; border-radius: 999px;
      border: 1px solid rgba(253, 224, 71, 0.85);
      background: linear-gradient(180deg, #ef4444 0%, #dc2626 48%, #b91c1c 52%, #991b1b 100%);
      box-shadow: inset 0 1px 0 rgba(254,249,195,0.55), 0 6px 22px rgba(153,27,27,0.48);
      color: #fffbeb; font-size: 12px; font-weight: 700; line-height: 1;
      letter-spacing: 0.01em; cursor: pointer; user-select: none; opacity: 0.96;
      transition: opacity .15s ease, transform .15s ease, box-shadow .15s ease;
    }
    .pill:hover { opacity: 1; box-shadow: inset 0 1px 0 rgba(254,249,195,0.75), 0 8px 26px rgba(185,28,28,0.6); }
    .pill.dragging { cursor: grabbing; opacity: 1; transform: scale(1.02); }
    .pill.success { background: linear-gradient(180deg, #10b981 0%, #059669 52%, #047857 100%); border-color: rgba(167,243,208,0.85); }
    .pill.offline { background: linear-gradient(180deg, #64748b 0%, #475569 52%, #334155 100%); border-color: rgba(203,213,225,0.75); }
    button { all: unset; cursor: pointer; color: inherit; font: inherit; }
    .grab { display: inline-flex; align-items: center; gap: 6px; }
    .count { display: inline-flex; align-items: center; justify-content: center; min-width: 20px; height: 18px; padding: 0 5px; border-radius: 999px; background: linear-gradient(180deg, #fde047 0%, #eab308 100%); font-size: 10.5px; font-weight: 800; color: #7f1d1d; box-shadow: 0 1px 3px rgba(0,0,0,0.25); }
    svg { width: 14px; height: 14px; flex-shrink: 0; }
    .chev { width: 13px; height: 13px; transition: transform .16s ease; }
    .close { display: inline-flex; align-items: center; justify-content: center; width: 17px; height: 17px; border-radius: 999px; color: rgba(254,243,199,0.92); font-size: 14px; }
    .close:hover { background: rgba(255,255,255,0.22); color: #fff; }
    .panel { display: none; width: 332px; max-width: calc(100vw - 24px); border-radius: 12px; border: 1px solid #f59e0b; background: #fff; color: #0f172a; box-shadow: 0 18px 40px rgba(127,29,29,0.35); overflow: hidden; font-size: 12px; }
    .panel-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 9px 12px; background: linear-gradient(180deg, #ef4444 0%, #dc2626 50%, #991b1b 100%); color: #fffbeb; }
    .panel-title { font-size: 12px; font-weight: 700; }
    .probe-btn { padding: 3px 8px; border-radius: 6px; background: rgba(255,255,255,0.2); border: 1px solid rgba(255,255,255,0.35); color: #fff; font-size: 10.5px; font-weight: 600; }
    .probe-btn:hover { background: rgba(255,255,255,0.32); }
    .probe-btn:disabled { opacity: 0.6; cursor: wait; }
    .panel-body { padding: 10px; display: flex; flex-direction: column; gap: 8px; }
    .probe-summary { display: none; padding: 6px 8px; border-radius: 6px; background: #fef2f2; border: 1px solid #fecaca; color: #991b1b; font-size: 11px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .field { display: none; flex-direction: column; gap: 3px; }
    .field label { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.03em; color: #475569; }
    .field select { width: 100%; padding: 5px 7px; border-radius: 7px; border: 1px solid #cbd5e1; background: #f8fafc; color: #0f172a; font-size: 11px; font-weight: 600; outline: none; }
    .hint { font-size: 10.5px; color: #64748b; padding: 0 2px; }
    .fmt-list { display: flex; flex-direction: column; gap: 4px; max-height: 270px; overflow-y: auto; padding-right: 2px; }
    .fmt-item { display: flex; align-items: center; gap: 8px; width: 100%; padding: 7px 9px; border-radius: 8px; border: 1px solid #e2e8f0; background: #f8fafc; color: #0f172a; font-size: 11.5px; font-weight: 600; cursor: pointer; transition: background .12s ease, border-color .12s ease, color .12s ease; }
    .fmt-item:hover { background: #fef2f2; border-color: #ef4444; color: #991b1b; }
    .fmt-item:active { background: #fee2e2; }
    .fmt-tag { display: inline-flex; align-items: center; justify-content: center; min-width: 48px; padding: 2px 5px; border-radius: 5px; background: linear-gradient(180deg, #dc2626 0%, #991b1b 100%); color: #fef08a; font-size: 9.5px; font-weight: 800; letter-spacing: 0.02em; flex-shrink: 0; }
    .fmt-item.is-audio .fmt-tag { background: linear-gradient(180deg, #b45309 0%, #78350f 100%); color: #fef9c3; }
    .fmt-label { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .fmt-size { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10.5px; font-weight: 700; color: #b45309; flex-shrink: 0; }
    .fmt-dl { font-size: 13px; font-weight: 800; color: #dc2626; flex-shrink: 0; }
    .footer-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding-top: 4px; border-top: 1px solid #e2e8f0; }
    .check-row { display: inline-flex; align-items: center; gap: 5px; font-size: 11px; color: #334155; cursor: pointer; }
    .check-row input { margin: 0; accent-color: #2563eb; }
    .open-link { font-size: 11px; font-weight: 700; color: #1d4ed8; cursor: pointer; }
    .open-link:hover { text-decoration: underline; }
    .status { display: none; padding: 6px 8px; border-radius: 6px; font-size: 11px; font-weight: 600; background: #f1f5f9; color: #334155; }
    .status.ok { background: #ecfdf5; color: #047857; border: 1px solid #a7f3d0; }
    .status.err { background: #fef2f2; color: #b91c1c; border: 1px solid #fecaca; }
  `;

  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    children.forEach((c) => node.append(c));
    return node;
  }

  function makeSvg(paths, className = "") {
    const svg = document.createElementNS(SVG_NS, "svg");
    if (className) svg.setAttribute("class", className);
    for (const [k, v] of Object.entries({
      viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "2.3",
      "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true",
    })) svg.setAttribute(k, v);
    for (const d of paths) {
      const p = document.createElementNS(SVG_NS, "path");
      p.setAttribute("d", d);
      svg.append(p);
    }
    return svg;
  }

  function isKnownStreamingPage(urlStr) {
    try {
      const u = new URL(urlStr);
      const host = u.hostname.toLowerCase();
      const path = u.pathname.toLowerCase();
      if (hostMatches(host, "youtube.com")) return /^\/(watch|shorts\/|live\/)/.test(path);
      if (host === "youtu.be") return path.length > 1;
      if (hostMatches(host, "tiktok.com")) return path.includes("/video/") || path.includes("/photo/");
      if (host === "fb.watch") return true;
      if (hostMatches(host, "facebook.com")) return /\/(watch|reel|videos\/)/.test(path);
      if (hostMatches(host, "instagram.com")) return /\/(reel|p|tv)\//.test(path);
      if (hostMatches(host, "x.com") || hostMatches(host, "twitter.com")) return path.includes("/status/");
      if (hostMatches(host, "vimeo.com")) return /^\/(\d+|video\/\d+)/.test(path);
      if (hostMatches(host, "dailymotion.com") || host === "dai.ly") return path.length > 1;
      if (hostMatches(host, "bilibili.com") || host === "b23.tv") {
        return path.startsWith("/video/") || path.startsWith("/bangumi/play/") || host === "b23.tv";
      }
      if (hostMatches(host, "reddit.com")) return path.includes("/comments/");
      return MEDIA_HOSTS.some((d) => hostMatches(host, d)) && path.length > 1;
    } catch {
      return false;
    }
  }

  function collectMediaElements(root = document, depth = 0, out = { videos: [], audios: [], iframes: [] }) {
    if (!root || depth > 3) return out;
    try {
      for (const v of root.querySelectorAll("video")) out.videos.push(v);
      for (const a of root.querySelectorAll("audio")) out.audios.push(a);
      if (depth === 0) {
        for (const f of root.querySelectorAll("iframe[src]")) out.iframes.push(f);
      }
      for (const node of root.querySelectorAll("*")) {
        if (node.id === HOST_ID) continue;
        if (node.shadowRoot) collectMediaElements(node.shadowRoot, depth + 1, out);
      }
    } catch {
      // ignore
    }
    return out;
  }

  function findMainMedia() {
    const { videos, iframes } = collectMediaElements();
    let best = null;
    let bestArea = 0;
    for (const v of videos) {
      const r = v.getBoundingClientRect();
      if (r.width < 160 || r.height < 100 || r.bottom < 0 || r.top > innerHeight) continue;
      const hasMedia = Boolean(v.currentSrc || v.src || v.querySelector("source[src]")) || v.readyState > 0 || !v.paused;
      if (!hasMedia && r.width < 300) continue;
      const area = r.width * r.height;
      if (area > bestArea) {
        bestArea = area;
        best = v;
      }
    }
    if (best) return best;
    for (const f of iframes) {
      const src = f.getAttribute("src") || "";
      if (!EMBED_PLAYER_PATTERNS.some((re) => re.test(src))) continue;
      const r = f.getBoundingClientRect();
      if (r.width < 220 || r.height < 140 || r.bottom < 0 || r.top > innerHeight) continue;
      const area = r.width * r.height;
      if (area > bestArea) {
        bestArea = area;
        best = f;
      }
    }
    return best;
  }

  function hasActiveDomMedia() {
    const { videos, audios, iframes } = collectMediaElements();
    for (const v of videos) {
      const r = v.getBoundingClientRect();
      const loaded = v.readyState > 0 || !v.paused || Boolean(v.currentSrc || v.src || v.querySelector("source[src]"));
      if (loaded && ((r.width >= 160 && r.height >= 100) || !v.paused)) return true;
    }
    for (const a of audios) {
      if (!a.paused || a.readyState >= 2 || Boolean(a.currentSrc || a.src)) return true;
    }
    for (const f of iframes) {
      const r = f.getBoundingClientRect();
      const src = f.getAttribute("src") || "";
      if (r.width >= 220 && r.height >= 140 && EMBED_PLAYER_PATTERNS.some((re) => re.test(src))) return true;
    }
    return false;
  }

  function collectDomMediaSources() {
    const { videos, audios, iframes } = collectMediaElements();
    const sources = [];
    const seen = new Set();
    const push = (url, kind, badge, label, isMedia) => {
      if (!isHttpUrl(url) || seen.has(url)) return;
      seen.add(url);
      sources.push({ url, kind, badge, label, is_media: isMedia, sizeText: "" });
    };
    for (const v of videos) {
      const r = v.getBoundingClientRect();
      if (r.width < 120 && r.height < 80 && v.paused) continue;
      for (const u of [v.currentSrc, v.src, ...Array.from(v.querySelectorAll("source")).map((s) => s.src)]) {
        if (isHttpUrl(u)) {
          const isManifest = /\.(m3u8|mpd)(\?|$)/i.test(u);
          push(u, isManifest ? "hls" : "video", isManifest ? "HLS" : "VIDEO", document.title ? `${document.title.slice(0, 42)} (HTML5 Video)` : "HTML5 Video Stream", isManifest);
        }
      }
    }
    for (const a of audios) {
      for (const u of [a.currentSrc, a.src, ...Array.from(a.querySelectorAll("source")).map((s) => s.src)]) {
        if (isHttpUrl(u)) {
          push(u, "audio", "AUDIO", document.title ? `${document.title.slice(0, 42)} (HTML5 Audio)` : "HTML5 Audio Stream", false);
        }
      }
    }
    for (const f of iframes) {
      const src = f.src || "";
      const r = f.getBoundingClientRect();
      if (r.width >= 220 && r.height >= 140 && isHttpUrl(src) && EMBED_PLAYER_PATTERNS.some((re) => re.test(src))) {
        let host = "Embedded Player";
        try { host = new URL(src).hostname.replace(/^www\./, ""); } catch { /* ignore */ }
        push(src, "embed", "EMBED", `Embedded Player (${host})`, true);
      }
    }
    return sources;
  }

  function buildMediaSourcesList() {
    const list = [];
    const seen = new Set();
    const pageUrl = location.href;
    const isKnown = isKnownStreamingPage(pageUrl);
    const domSources = collectDomMediaSources();

    if (isHttpUrl(pageUrl) && (isKnown || sniffedMedia.length > 0 || domSources.length > 0 || hasActiveDomMedia())) {
      list.push({
        url: pageUrl,
        kind: "page",
        badge: isKnown ? "SITE" : "PAGE",
        label: (document.title || "Current Page Media").trim().slice(0, 52),
        is_media: true,
        sizeText: "yt-dlp",
      });
      seen.add(pageUrl);
    }
    for (const item of sniffedMedia) {
      if (!isHttpUrl(item.url) || seen.has(item.url)) continue;
      seen.add(item.url);
      list.push(item);
    }
    for (const item of domSources) {
      if (!isHttpUrl(item.url) || seen.has(item.url)) continue;
      seen.add(item.url);
      list.push(item);
    }
    return list;
  }

  function getBestDefaultSource(sources) {
    if (!sources.length) return null;
    if (isKnownStreamingPage(location.href)) return sources[0];
    return (
      sources.find((s) => s.kind === "hls" || s.kind === "dash") ||
      sources.find((s) => s.kind === "video") ||
      sources.find((s) => s.kind === "embed") ||
      sources.find((s) => s.kind === "audio") ||
      sources[0]
    );
  }

  function formatTagFromOption(f) {
    if (f.tag) return f.tag;
    const id = String(f.id || "").toLowerCase();
    if (id.includes("2160")) return "4K";
    if (id.includes("1440")) return "2K";
    if (id.includes("1080")) return "1080p";
    if (id.includes("720")) return "720p";
    if (id.includes("480")) return "480p";
    if (id.includes("360")) return "360p";
    if (id === "best-mp4") return "4K MAX";
    if (f.ext) return String(f.ext).toUpperCase();
    return f.audioOnly ? "AUDIO" : "VIDEO";
  }

  function formatBytesShort(bytes) {
    if (!bytes || bytes <= 0) return "";
    const units = ["B", "KB", "MB", "GB", "TB"];
    let idx = 0;
    let val = bytes;
    while (val >= 1024 && idx < units.length - 1) {
      val /= 1024;
      idx++;
    }
    return `${val.toFixed(idx >= 2 ? 2 : 1)} ${units[idx]}`;
  }

  function getActiveFormatsList() {
    if (probedData?.formats?.length) {
      const mapped = probedData.formats.map((f) => ({
        id: f.id,
        tag: formatTagFromOption(f),
        label: f.label,
        sizeText: formatBytesShort(f.filesizeApprox),
        formatSelector: f.formatSelector,
        outputFormat: f.ext,
        audioOnly: Boolean(f.audioOnly),
        audioQuality: f.id === "audio-mp3-320" ? "320K" : f.id === "audio-mp3" ? "192K" : undefined,
        directOriginal: false,
      }));
      mapped.push({
        id: "direct-original",
        tag: "ORIG",
        label: "Original Stream / Direct File",
        sizeText: "",
        formatSelector: null,
        outputFormat: null,
        audioOnly: false,
        directOriginal: true,
      });
      return mapped;
    }
    return DEFAULT_FORMATS;
  }

  function formatDuration(seconds) {
    if (!seconds || seconds <= 0) return "";
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);
    const pad = (n) => String(n).padStart(2, "0");
    return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
  }

  function position() {
    if (!hostEl) return;
    const s = hostEl.style;
    if (dragged) {
      s.left = `${Math.min(Math.max(8, dragged.left), Math.max(8, innerWidth - 260))}px`;
      s.top = `${Math.min(Math.max(8, dragged.top), Math.max(8, innerHeight - 50))}px`;
      s.right = "auto";
      return;
    }
    const media = findMainMedia();
    if (media) {
      const r = media.getBoundingClientRect();
      s.top = `${Math.max(12, Math.min(r.top + 12, innerHeight - 60))}px`;
      s.right = `${Math.max(12, Math.min(innerWidth - r.right + 12, innerWidth - 260))}px`;
    } else {
      s.top = "72px";
      s.right = "20px";
    }
    s.left = "auto";
  }

  function removePill() {
    hostEl?.remove();
    hostEl = null;
    uiRefs = null;
    panelOpen = false;
  }

  function setStatus(text, kind = "") {
    if (!uiRefs) return;
    uiRefs.statusEl.textContent = text;
    uiRefs.statusEl.className = kind ? `status ${kind}` : "status";
    uiRefs.statusEl.style.display = text ? "block" : "none";
  }

  async function runAutoProbe(force = false) {
    if (!uiRefs || probingNow) return;
    const sources = buildMediaSourcesList();
    const chosen = sources.find((s) => s.url === selectedSourceUrl) || getBestDefaultSource(sources);
    const targetUrl = chosen?.url || location.href;
    if (!force && probedForUrl === targetUrl && probedData) return;

    probingNow = true;
    uiRefs.probeBtn.disabled = true;
    uiRefs.probeBtn.textContent = "Probing…";
    try {
      const res = await send("PROBE_MEDIA", {
        payload: { url: targetUrl, referrer: location.href },
      });
      if (res?.ok && res.result) {
        probedData = res.result;
        probedForUrl = targetUrl;
        renderOptionsPanel();
      } else if (force) {
        setStatus(
          res?.offline
            ? "ไทยDM isn't running. Launch ไทยDM first."
            : res?.message || "Could not probe exact formats — click any preset below to download.",
          "err"
        );
      }
    } finally {
      probingNow = false;
      if (uiRefs) {
        uiRefs.probeBtn.disabled = false;
        uiRefs.probeBtn.textContent = "Refresh";
      }
    }
  }

  async function downloadFormat(fmt, autoStart = true) {
    if (!uiRefs) return;
    const sources = buildMediaSourcesList();
    const chosenSource = sources.find((s) => s.url === selectedSourceUrl) || getBestDefaultSource(sources);
    const targetUrl = chosenSource?.url || location.href;

    const isDirectOriginal = Boolean(fmt?.directOriginal);
    const isMedia = isDirectOriginal
      ? Boolean(chosenSource?.kind === "hls" || chosenSource?.kind === "dash" || chosenSource?.kind === "page")
      : true;
    const cleanTitle = (probedData?.title || document.title || "").trim().slice(0, 90);
    const suggestedFilename = cleanTitle && fmt?.outputFormat ? `${cleanTitle}.${fmt.outputFormat}` : undefined;

    setStatus(autoStart ? `Starting "${fmt.label}" in ไทยDM…` : "Opening in ไทยDM…");

    const res = await send("SEND_URL", {
      payload: {
        url: targetUrl,
        filename: suggestedFilename,
        referrer: chosenSource?.referrer || location.href,
        is_media: isMedia,
        auto_start: autoStart,
        format_selector: isDirectOriginal ? undefined : fmt?.formatSelector || undefined,
        audio_only: isDirectOriginal ? false : Boolean(fmt?.audioOnly),
        output_format: isDirectOriginal ? undefined : fmt?.outputFormat || undefined,
        audio_quality: isDirectOriginal ? undefined : fmt?.audioQuality || undefined,
        embed_subtitles: isDirectOriginal ? false : Boolean(includeSubtitles),
      },
    });

    if (res?.ok) {
      uiRefs.pill.classList.add("success");
      setStatus(autoStart ? `Download started: ${fmt.label} ✓` : "Opened in ไทยDM ✓", "ok");
      setTimeout(() => uiRefs?.pill?.classList.remove("success"), 2400);
    } else {
      uiRefs.pill.classList.add("offline");
      setStatus(res?.offline ? "ไทยDM isn't running. Launch ไทยDM first." : res?.message || "Couldn't start download.", "err");
      setTimeout(() => uiRefs?.pill?.classList.remove("offline"), 2800);
    }
  }

  function renderOptionsPanel() {
    if (!uiRefs) return;
    const sources = buildMediaSourcesList();
    const formats = getActiveFormatsList();

    uiRefs.countBadge.textContent = String(formats.length);
    uiRefs.countBadge.style.display = "inline-flex";

    if (!selectedSourceUrl || !sources.some((s) => s.url === selectedSourceUrl)) {
      const best = getBestDefaultSource(sources);
      selectedSourceUrl = best ? best.url : location.href;
    }

    if (sources.length > 1) {
      uiRefs.sourceWrap.style.display = "flex";
      uiRefs.sourceSelect.textContent = "";
      for (const s of sources) {
        const meta = s.sizeText ? ` [${s.sizeText}]` : "";
        uiRefs.sourceSelect.append(el("option", { value: s.url }, [`[${s.badge}] ${s.label}${meta}`]));
      }
      uiRefs.sourceSelect.value = selectedSourceUrl;
    } else {
      uiRefs.sourceWrap.style.display = "none";
    }

    if (probedData?.title) {
      const dur = formatDuration(probedData.durationSeconds);
      uiRefs.probeSummary.textContent = `${probedData.title}${dur ? ` (${dur})` : ""}`;
      uiRefs.probeSummary.style.display = "block";
    } else {
      uiRefs.probeSummary.style.display = "none";
    }

    uiRefs.formatList.textContent = "";
    formats.forEach((f) => {
      const children = [
        el("span", { class: "fmt-tag" }, [f.tag]),
        el("span", { class: "fmt-label" }, [f.label]),
      ];
      if (f.sizeText) children.push(el("span", { class: "fmt-size" }, [f.sizeText]));
      children.push(el("span", { class: "fmt-dl", "aria-hidden": "true" }, ["↓"]));
      const btn = el(
        "button",
        {
          class: f.audioOnly ? "fmt-item is-audio" : "fmt-item",
          type: "button",
          title: `Click to start downloading ${f.label}`,
        },
        children
      );
      btn.addEventListener("click", () => downloadFormat(f, true));
      uiRefs.formatList.append(btn);
    });

    uiRefs.panel.style.display = panelOpen ? "block" : "none";
    uiRefs.chevron.style.transform = panelOpen ? "rotate(180deg)" : "rotate(0deg)";
  }

  function createPill() {
    if (hostEl?.isConnected) return;

    hostEl = el("div", { id: HOST_ID });
    Object.assign(hostEl.style, { position: "fixed", zIndex: "2147483646", top: "72px", right: "20px", pointerEvents: "auto" });
    const shadow = hostEl.attachShadow({ mode: "closed" });

    const style = document.createElement("style");
    style.textContent = STYLE;

    const dlIcon = makeSvg(["M12 3v12", "m7 11 5 5 5-5", "M5 20h14"]);
    const label = el("span", {}, ["Download with ไทยDM"]);
    const countBadge = el("span", { class: "count" }, [String(DEFAULT_FORMATS.length)]);
    const chevron = makeSvg(["m6 9 6 6 6-6"], "chev");
    const toggleBtn = el("button", { class: "grab", type: "button" }, [dlIcon, label, countBadge, chevron]);
    const closeBtn = el("button", { class: "close", type: "button", title: "Hide on this page", "aria-label": "Hide" }, ["×"]);
    const pill = el("div", { class: "pill", title: "Click to choose a format & download · drag to move" }, [toggleBtn, closeBtn]);

    const probeBtn = el("button", { class: "probe-btn", type: "button", title: "Refresh detected formats from ไทยDM" }, ["Refresh"]);
    const panelHead = el("div", { class: "panel-head" }, [
      el("span", { class: "panel-title" }, ["Choose format to download (ไทยDM)"]),
      probeBtn,
    ]);
    const probeSummary = el("div", { class: "probe-summary" });
    const sourceSelect = el("select");
    const sourceWrap = el("div", { class: "field" }, [el("label", {}, ["Media Stream"]), sourceSelect]);
    const hint = el("div", { class: "hint" }, ["Click any format below to start downloading immediately:"]);
    const formatList = el("div", { class: "fmt-list" });
    const subsCheck = el("input", { type: "checkbox" });
    const openAppBtn = el("button", { class: "open-link", type: "button" }, ["Open in ไทยDM…"]);
    const footerRow = el("div", { class: "footer-row" }, [
      el("label", { class: "check-row" }, [subsCheck, el("span", {}, ["Include Subtitles"])]),
      openAppBtn,
    ]);
    const statusEl = el("div", { class: "status" });

    const panelBody = el("div", { class: "panel-body" }, [
      probeSummary, sourceWrap, hint, formatList, footerRow, statusEl,
    ]);
    const panel = el("div", { class: "panel" }, [panelHead, panelBody]);
    const wrap = el("div", { class: "wrap" }, [pill, panel]);
    shadow.append(style, wrap);

    uiRefs = {
      pill, countBadge, chevron, panel, probeBtn, probeSummary,
      sourceWrap, sourceSelect, formatList, subsCheck, openAppBtn, statusEl,
    };

    // Drag handling — never capture pointer on pointerdown so clicks always fire!
    let down = false, moved = false, activePointerId = null, sx = 0, sy = 0, ox = 0, oy = 0;
    pill.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      if (e.composedPath().includes(closeBtn)) return;
      down = true; moved = false; activePointerId = e.pointerId;
      sx = e.clientX; sy = e.clientY;
      const r = hostEl.getBoundingClientRect();
      ox = r.left; oy = r.top;
    });
    addEventListener("pointermove", (e) => {
      if (!down || e.pointerId !== activePointerId) return;
      const dx = e.clientX - sx, dy = e.clientY - sy;
      if (!moved && Math.hypot(dx, dy) > 6) {
        moved = true;
        pill.classList.add("dragging");
      }
      if (moved) {
        dragged = { left: ox + dx, top: oy + dy };
        position();
      }
    });
    const endDrag = (e) => {
      if (!down || e.pointerId !== activePointerId) return;
      down = false; activePointerId = null;
      pill.classList.remove("dragging");
    };
    addEventListener("pointerup", endDrag);
    addEventListener("pointercancel", endDrag);

    toggleBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (moved) { moved = false; return; }
      panelOpen = !panelOpen;
      renderOptionsPanel();
      if (panelOpen) runAutoProbe(false);
    });

    closeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      dismissedForUrl = location.href;
      removePill();
    });

    sourceSelect.addEventListener("change", () => {
      selectedSourceUrl = sourceSelect.value;
      probedData = null;
      probedForUrl = null;
      renderOptionsPanel();
      runAutoProbe(false);
    });

    subsCheck.addEventListener("change", () => {
      includeSubtitles = subsCheck.checked;
    });

    probeBtn.addEventListener("click", () => runAutoProbe(true));

    openAppBtn.addEventListener("click", () => {
      const formats = getActiveFormatsList();
      downloadFormat(formats[0], false);
    });

    document.documentElement.append(hostEl);
    position();
    renderOptionsPanel();
  }

  function shouldShowGrabber() {
    if (sniffedMedia.length > 0) return true;
    if (isKnownStreamingPage(location.href)) return true;
    if (hasActiveDomMedia()) return true;
    return false;
  }

  async function refreshSniffedMedia() {
    const res = await send("GET_TAB_MEDIA");
    if (res?.ok && Array.isArray(res.items)) {
      sniffedMedia = res.items;
      if (enabled && sniffedMedia.length > 0 && dismissedForUrl !== location.href) {
        createPill();
        renderOptionsPanel();
      }
    }
  }

  function sync() {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      dismissedForUrl = null;
      dragged = null;
      probedData = null;
      probedForUrl = null;
      selectedSourceUrl = null;
      panelOpen = false;
      sniffedMedia = [];
      refreshSniffedMedia();
    }
    if (!enabled || dismissedForUrl === location.href) {
      removePill();
      return;
    }
    if (shouldShowGrabber()) {
      createPill();
      position();
      if (!panelOpen) renderOptionsPanel();
    } else if (!panelOpen) {
      removePill();
    }
  }

  function schedulePosition() {
    if (rafId) return;
    rafId = requestAnimationFrame(() => {
      rafId = null;
      position();
    });
  }

  browser.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && "showPill" in changes) {
      enabled = Boolean(changes.showPill.newValue);
      sync();
    }
  });

  browser.runtime.onMessage.addListener((msg) => {
    if (msg?.type === "MEDIA_DETECTED" && Array.isArray(msg.items)) {
      sniffedMedia = msg.items;
      if (enabled && dismissedForUrl !== location.href) {
        createPill();
        renderOptionsPanel();
      }
    }
  });

  getSettings().then((s) => {
    enabled = s.showPill;
    refreshSniffedMedia();
    sync();
    setInterval(sync, 1500);
    addEventListener("resize", schedulePosition, { passive: true });
    addEventListener("scroll", schedulePosition, { passive: true });

    // Intercept clicks on magnet:? links and send them directly to ไทยDM when online
    document.addEventListener(
      "click",
      (e) => {
        const anchor = e.target?.closest?.('a[href^="magnet:"], a[href^="MAGNET:"]');
        if (!anchor) return;
        const magnetHref = anchor.getAttribute("href");
        if (!magnetHref) return;
        e.preventDefault();
        e.stopPropagation();
        send("SEND_URL", {
          payload: {
            url: magnetHref,
            referrer: location.href,
            is_media: false,
          },
        }).then((res) => {
          if (res?.offline) {
            location.href = magnetHref;
          }
        });
      },
      true
    );

    let mutationTimer = null;
    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        for (const node of m.addedNodes) {
          if (node.nodeType !== 1) continue;
          const tag = node.tagName;
          if (tag === "VIDEO" || tag === "AUDIO" || tag === "IFRAME" || node.querySelector?.("video,audio,iframe")) {
            if (!mutationTimer) {
              mutationTimer = setTimeout(() => {
                mutationTimer = null;
                sync();
              }, 300);
            }
            return;
          }
        }
      }
    });
    if (document.documentElement) {
      observer.observe(document.documentElement, { childList: true, subtree: true });
    }
  });
})();
