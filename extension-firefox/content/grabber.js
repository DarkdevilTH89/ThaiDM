/**
 * ไทยDM for Firefox — Universal Floating Media Grabber & Download Options Panel.
 * Detects multimedia on ANY website (streaming platforms, HLS .m3u8, DASH .mpd, HTML5 <video>/<audio>, embeds)
 * and renders a draggable Royal Blue prompt with wide download options inside a closed Shadow DOM.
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

  const DEFAULT_FORMAT_PRESETS = [
    {
      group: "Video — Best Quality (up to 4K Max)",
      items: [
        {
          id: "best-mp4",
          label: "Best Quality up to 4K (MP4)",
          formatSelector:
            "bestvideo[height<=2160][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=2160]+bestaudio/best[height<=2160][ext=mp4]/best[height<=2160]/best",
          outputFormat: "mp4",
          audioOnly: false,
        },
        {
          id: "best-mkv",
          label: "Best Quality up to 4K (MKV — Original Codecs)",
          formatSelector: "bestvideo[height<=2160]+bestaudio/best[height<=2160]/best",
          outputFormat: "mkv",
          audioOnly: false,
        },
        {
          id: "best-webm",
          label: "Best Quality up to 4K (WebM)",
          formatSelector:
            "bestvideo[height<=2160][ext=webm]+bestaudio[ext=webm]/bestvideo[height<=2160]+bestaudio/best[height<=2160]/best",
          outputFormat: "webm",
          audioOnly: false,
        },
      ],
    },
    {
      group: "Video — Resolution",
      items: [
        {
          id: "mp4-2160p",
          label: "4K 2160p (MP4)",
          formatSelector:
            "bestvideo[height<=2160][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=2160]+bestaudio/best[height<=2160]/best",
          outputFormat: "mp4",
          audioOnly: false,
        },
        {
          id: "mp4-1440p",
          label: "2K 1440p (MP4)",
          formatSelector:
            "bestvideo[height<=1440][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=1440]+bestaudio/best[height<=1440]/best",
          outputFormat: "mp4",
          audioOnly: false,
        },
        {
          id: "mp4-1080p",
          label: "Full HD 1080p (MP4)",
          formatSelector:
            "bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=1080]+bestaudio/best[height<=1080]/best",
          outputFormat: "mp4",
          audioOnly: false,
        },
        {
          id: "mp4-720p",
          label: "HD 720p (MP4)",
          formatSelector:
            "bestvideo[height<=720][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=720]+bestaudio/best[height<=720]/best",
          outputFormat: "mp4",
          audioOnly: false,
        },
        {
          id: "mp4-480p",
          label: "SD 480p (MP4)",
          formatSelector:
            "bestvideo[height<=480][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=480]+bestaudio/best[height<=480]/best",
          outputFormat: "mp4",
          audioOnly: false,
        },
        {
          id: "mp4-360p",
          label: "Low 360p (MP4)",
          formatSelector:
            "bestvideo[height<=360][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=360]+bestaudio/best[height<=360]/best",
          outputFormat: "mp4",
          audioOnly: false,
        },
      ],
    },
    {
      group: "Audio Only",
      items: [
        {
          id: "audio-mp3-320",
          label: "MP3 (320kbps High)",
          formatSelector: "bestaudio/best",
          outputFormat: "mp3",
          audioQuality: "320K",
          audioOnly: true,
        },
        {
          id: "audio-mp3",
          label: "MP3 (192kbps Standard)",
          formatSelector: "bestaudio/best",
          outputFormat: "mp3",
          audioQuality: "192K",
          audioOnly: true,
        },
        {
          id: "audio-mp3-128",
          label: "MP3 (128kbps Compact)",
          formatSelector: "bestaudio/best",
          outputFormat: "mp3",
          audioQuality: "128K",
          audioOnly: true,
        },
        {
          id: "audio-m4a",
          label: "M4A (AAC)",
          formatSelector: "bestaudio[ext=m4a]/bestaudio/best",
          outputFormat: "m4a",
          audioQuality: "0",
          audioOnly: true,
        },
        {
          id: "audio-flac",
          label: "FLAC (Lossless)",
          formatSelector: "bestaudio/best",
          outputFormat: "flac",
          audioQuality: "0",
          audioOnly: true,
        },
        {
          id: "audio-wav",
          label: "WAV (Uncompressed)",
          formatSelector: "bestaudio/best",
          outputFormat: "wav",
          audioQuality: "0",
          audioOnly: true,
        },
        {
          id: "audio-opus",
          label: "Opus",
          formatSelector: "bestaudio/best",
          outputFormat: "opus",
          audioQuality: "0",
          audioOnly: true,
        },
      ],
    },
    {
      group: "Direct Stream",
      items: [
        {
          id: "direct-original",
          label: "Original Stream / Direct File (No Re-encode)",
          formatSelector: null,
          outputFormat: null,
          audioOnly: false,
          directOriginal: true,
        },
      ],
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
  let selectedSourceUrl = null;
  let selectedFormatId = "best-mp4";
  let includeSubtitles = false;
  let uiRefs = null;

  const STYLE = `
    :host { all: initial; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Noto Sans Thai", sans-serif; }
    * { box-sizing: border-box; }
    .wrap { display: flex; flex-direction: column; align-items: flex-end; gap: 6px; }
    .pill {
      display: inline-flex; align-items: center; gap: 7px;
      padding: 6px 9px 6px 11px; border-radius: 999px;
      border: 1px solid rgba(147, 197, 253, 0.78);
      background: linear-gradient(180deg, #3b82f6 0%, #2563eb 48%, #1e40af 52%, #1d4ed8 100%);
      box-shadow: inset 0 1px 0 rgba(255,255,255,0.44), 0 6px 20px rgba(15,23,42,0.4);
      color: #fff; font-size: 12px; font-weight: 600; line-height: 1;
      letter-spacing: 0.01em; cursor: grab; user-select: none; opacity: 0.94;
      transition: opacity .16s ease, transform .16s ease, box-shadow .16s ease;
    }
    .pill:hover { opacity: 1; box-shadow: inset 0 1px 0 rgba(255,255,255,0.55), 0 8px 24px rgba(30,64,175,0.48); }
    .pill.dragging { cursor: grabbing; opacity: 1; transform: scale(1.02); }
    .pill.success { background: linear-gradient(180deg, #10b981 0%, #059669 52%, #047857 100%); border-color: rgba(167,243,208,0.85); }
    .pill.offline { background: linear-gradient(180deg, #64748b 0%, #475569 52%, #334155 100%); border-color: rgba(203,213,225,0.75); }
    button { all: unset; cursor: pointer; color: inherit; font: inherit; }
    .grab { display: inline-flex; align-items: center; gap: 6px; }
    .count { display: none; align-items: center; justify-content: center; min-width: 17px; height: 17px; padding: 0 5px; border-radius: 999px; background: rgba(255,255,255,0.24); font-size: 10px; font-weight: 700; color: #fff; }
    svg { width: 14px; height: 14px; flex-shrink: 0; }
    .chev { width: 13px; height: 13px; transition: transform .16s ease; }
    .close { display: inline-flex; align-items: center; justify-content: center; width: 17px; height: 17px; border-radius: 999px; color: rgba(219,234,254,0.92); font-size: 14px; }
    .close:hover { background: rgba(255,255,255,0.22); color: #fff; }
    .panel { display: none; width: 318px; border-radius: 12px; border: 1px solid #93c5fd; background: #fff; color: #0f172a; box-shadow: 0 16px 36px rgba(15,23,42,0.35); overflow: hidden; font-size: 12px; }
    .panel-head { display: flex; align-items: center; justify-content: space-between; padding: 9px 12px; background: linear-gradient(180deg, #3b82f6 0%, #2563eb 50%, #1e40af 100%); color: #fff; }
    .panel-title { font-size: 12px; font-weight: 700; }
    .probe-btn { padding: 3px 8px; border-radius: 6px; background: rgba(255,255,255,0.2); border: 1px solid rgba(255,255,255,0.35); color: #fff; font-size: 10.5px; font-weight: 600; }
    .probe-btn:hover { background: rgba(255,255,255,0.32); }
    .probe-btn:disabled { opacity: 0.6; cursor: wait; }
    .panel-body { padding: 11px 12px 12px; display: flex; flex-direction: column; gap: 9px; }
    .probe-summary { display: none; padding: 6px 8px; border-radius: 6px; background: #eff6ff; border: 1px solid #bfdbfe; color: #1e3a8a; font-size: 11px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .field { display: flex; flex-direction: column; gap: 4px; }
    .field label { font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.03em; color: #475569; }
    .field select { width: 100%; padding: 6px 8px; border-radius: 7px; border: 1px solid #cbd5e1; background: #f8fafc; color: #0f172a; font-size: 11.5px; font-weight: 600; outline: none; }
    .field select:focus { border-color: #2563eb; background: #fff; }
    .check-row { display: flex; align-items: center; gap: 6px; font-size: 11.5px; color: #334155; cursor: pointer; }
    .check-row input { margin: 0; accent-color: #2563eb; }
    .actions { display: grid; grid-template-columns: 1fr 1fr; gap: 7px; padding-top: 2px; }
    .btn-primary { text-align: center; border: 1px solid #1d4ed8; border-radius: 8px; padding: 7px 10px; background: linear-gradient(180deg, #3b82f6 0%, #2563eb 50%, #1e40af 100%); color: #fff; font-size: 11.5px; font-weight: 700; }
    .btn-primary:hover { opacity: 0.94; }
    .btn-primary:disabled { opacity: 0.55; cursor: not-allowed; }
    .btn-secondary { text-align: center; border: 1px solid #cbd5e1; border-radius: 8px; padding: 7px 10px; background: #f1f5f9; color: #1e293b; font-size: 11.5px; font-weight: 600; }
    .btn-secondary:hover { background: #e2e8f0; }
    .btn-secondary:disabled { opacity: 0.55; cursor: not-allowed; }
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

  function findFormatOptionById(id) {
    if (probedData?.formats?.length) {
      const found = probedData.formats.find((f) => f.id === id);
      if (found) {
        return {
          id: found.id,
          label: found.label,
          formatSelector: found.formatSelector,
          outputFormat: found.ext,
          audioOnly: Boolean(found.audioOnly),
          audioQuality: found.id === "audio-mp3-320" ? "320K" : found.id === "audio-mp3" ? "192K" : undefined,
        };
      }
    }
    for (const grp of DEFAULT_FORMAT_PRESETS) {
      const found = grp.items.find((f) => f.id === id);
      if (found) return found;
    }
    return DEFAULT_FORMAT_PRESETS[0].items[0];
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
      s.right = `${Math.max(12, innerWidth - r.right + 12)}px`;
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

  function renderOptionsPanel() {
    if (!uiRefs) return;
    const sources = buildMediaSourcesList();
    const count = Math.max(1, sources.length);
    uiRefs.countBadge.textContent = String(count);
    uiRefs.countBadge.style.display = count > 1 ? "inline-flex" : "none";

    if (!selectedSourceUrl || !sources.some((s) => s.url === selectedSourceUrl)) {
      const best = getBestDefaultSource(sources);
      selectedSourceUrl = best ? best.url : location.href;
    }

    uiRefs.sourceSelect.textContent = "";
    for (const s of sources) {
      const meta = s.sizeText ? ` [${s.sizeText}]` : "";
      const opt = el("option", { value: s.url }, [`[${s.badge}] ${s.label}${meta}`]);
      uiRefs.sourceSelect.append(opt);
    }
    uiRefs.sourceSelect.value = selectedSourceUrl;

    uiRefs.formatSelect.textContent = "";
    if (probedData?.formats?.length) {
      for (const f of probedData.formats) {
        uiRefs.formatSelect.append(el("option", { value: f.id }, [f.label]));
      }
      if (!probedData.formats.some((f) => f.id === selectedFormatId)) {
        selectedFormatId = probedData.formats[0].id;
      }
      uiRefs.formatSelect.value = selectedFormatId;
      const dur = formatDuration(probedData.durationSeconds);
      uiRefs.probeSummary.textContent = `${probedData.title || "Media detected"}${dur ? ` (${dur})` : ""}`;
      uiRefs.probeSummary.style.display = "block";
    } else {
      for (const grp of DEFAULT_FORMAT_PRESETS) {
        const og = el("optgroup", { label: grp.group });
        for (const f of grp.items) {
          og.append(el("option", { value: f.id }, [f.label]));
        }
        uiRefs.formatSelect.append(og);
      }
      uiRefs.formatSelect.value = selectedFormatId;
      uiRefs.probeSummary.style.display = "none";
    }

    uiRefs.panel.style.display = panelOpen ? "block" : "none";
    uiRefs.chevron.style.transform = panelOpen ? "rotate(180deg)" : "rotate(0deg)";
  }

  async function triggerDownload(autoStart) {
    if (!uiRefs) return;
    const sources = buildMediaSourcesList();
    const chosenSource = sources.find((s) => s.url === selectedSourceUrl) || getBestDefaultSource(sources);
    const targetUrl = chosenSource?.url || location.href;
    const fmt = findFormatOptionById(selectedFormatId);
    const isDirectOriginal = Boolean(fmt?.directOriginal);
    const isMedia = isDirectOriginal
      ? Boolean(chosenSource?.kind === "hls" || chosenSource?.kind === "dash" || chosenSource?.kind === "page")
      : true;
    const cleanTitle = (probedData?.title || document.title || "").trim().slice(0, 90);
    const suggestedFilename = cleanTitle && fmt?.outputFormat ? `${cleanTitle}.${fmt.outputFormat}` : undefined;

    uiRefs.downloadNowBtn.disabled = true;
    uiRefs.openAppBtn.disabled = true;
    setStatus(autoStart ? "Starting download in ไทยDM…" : "Opening in ไทยDM…");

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

    uiRefs.downloadNowBtn.disabled = false;
    uiRefs.openAppBtn.disabled = false;

    if (res?.ok) {
      uiRefs.pill.classList.add("success");
      setStatus(res.message || "Sent to ไทยDM ✓", "ok");
      setTimeout(() => uiRefs?.pill?.classList.remove("success"), 2400);
    } else {
      uiRefs.pill.classList.add("offline");
      setStatus(res?.offline ? "ไทยDM isn't running. Launch ไทยDM first." : res?.message || "Couldn't send.", "err");
      setTimeout(() => uiRefs?.pill?.classList.remove("offline"), 2600);
    }
  }

  function createPill() {
    if (hostEl?.isConnected) return;

    hostEl = el("div", { id: HOST_ID });
    Object.assign(hostEl.style, { position: "fixed", zIndex: "2147483646", top: "72px", right: "20px", pointerEvents: "auto" });
    const shadow = hostEl.attachShadow({ mode: "closed" });

    const style = document.createElement("style");
    style.textContent = STYLE;

    const dlIcon = makeSvg(["M12 3v12", "m7 11 5 5 5-5", "M5 20h14"]);
    const label = el("span", {}, ["Download media? · ไทยDM"]);
    const countBadge = el("span", { class: "count" }, ["1"]);
    const chevron = makeSvg(["m6 9 6 6 6-6"], "chev");
    const toggleBtn = el("button", { class: "grab", type: "button" }, [dlIcon, label, countBadge, chevron]);
    const closeBtn = el("button", { class: "close", type: "button", title: "Hide on this page", "aria-label": "Hide" }, ["×"]);
    const pill = el("div", { class: "pill", title: "Click for download options · drag to move" }, [toggleBtn, closeBtn]);

    const probeBtn = el("button", { class: "probe-btn", type: "button", title: "Query exact resolutions from ไทยDM" }, ["Probe Formats"]);
    const panelHead = el("div", { class: "panel-head" }, [
      el("span", { class: "panel-title" }, ["Download this media with ไทยDM"]),
      probeBtn,
    ]);
    const probeSummary = el("div", { class: "probe-summary" });
    const sourceSelect = el("select");
    const formatSelect = el("select");
    const subsCheck = el("input", { type: "checkbox" });
    const downloadNowBtn = el("button", { class: "btn-primary", type: "button" }, ["Download Now"]);
    const openAppBtn = el("button", { class: "btn-secondary", type: "button" }, ["Open in ไทยDM"]);
    const statusEl = el("div", { class: "status" });

    const panelBody = el("div", { class: "panel-body" }, [
      probeSummary,
      el("div", { class: "field" }, [el("label", {}, ["Detected Media Source"]), sourceSelect]),
      el("div", { class: "field" }, [el("label", {}, ["Quality & Format"]), formatSelect]),
      el("label", { class: "check-row" }, [subsCheck, el("span", {}, ["Download & embed subtitles (when available)"])]),
      el("div", { class: "actions" }, [downloadNowBtn, openAppBtn]),
      statusEl,
    ]);
    const panel = el("div", { class: "panel" }, [panelHead, panelBody]);
    const wrap = el("div", { class: "wrap" }, [pill, panel]);
    shadow.append(style, wrap);

    uiRefs = {
      pill, countBadge, chevron, panel, probeBtn, probeSummary,
      sourceSelect, formatSelect, subsCheck, downloadNowBtn, openAppBtn, statusEl,
    };

    // Drag vs click
    let down = false, moved = false, sx = 0, sy = 0, ox = 0, oy = 0;
    pill.addEventListener("pointerdown", (e) => {
      if (e.composedPath().includes(closeBtn)) return;
      down = true; moved = false;
      sx = e.clientX; sy = e.clientY;
      const r = hostEl.getBoundingClientRect();
      ox = r.left; oy = r.top;
      pill.setPointerCapture(e.pointerId);
    });
    pill.addEventListener("pointermove", (e) => {
      if (!down) return;
      const dx = e.clientX - sx, dy = e.clientY - sy;
      if (!moved && Math.hypot(dx, dy) > 5) {
        moved = true;
        pill.classList.add("dragging");
      }
      if (moved) {
        dragged = { left: ox + dx, top: oy + dy };
        position();
      }
    });
    const endDrag = (e) => {
      if (!down) return;
      down = false;
      pill.classList.remove("dragging");
      try { pill.releasePointerCapture(e.pointerId); } catch { /* not captured */ }
    };
    pill.addEventListener("pointerup", endDrag);
    pill.addEventListener("pointercancel", endDrag);

    toggleBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (moved) { moved = false; return; }
      panelOpen = !panelOpen;
      renderOptionsPanel();
    });

    closeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      dismissedForUrl = location.href;
      removePill();
    });

    sourceSelect.addEventListener("change", () => {
      selectedSourceUrl = sourceSelect.value;
      probedData = null;
      renderOptionsPanel();
    });

    formatSelect.addEventListener("change", () => {
      selectedFormatId = formatSelect.value;
    });

    subsCheck.addEventListener("change", () => {
      includeSubtitles = subsCheck.checked;
    });

    probeBtn.addEventListener("click", async () => {
      probeBtn.disabled = true;
      probeBtn.textContent = "Probing…";
      setStatus("Fetching available resolutions from ไทยDM…");
      try {
        const res = await send("PROBE_MEDIA", {
          payload: { url: selectedSourceUrl || location.href, referrer: location.href },
        });
        if (res?.ok && res.result) {
          probedData = res.result;
          setStatus(`Found ${res.result.formats?.length || 0} download options.`, "ok");
          renderOptionsPanel();
        } else {
          setStatus(
            res?.offline ? "ไทยDM isn't running. Launch ไทยDM first." : res?.message || "Could not probe formats; presets still work.",
            "err"
          );
        }
      } finally {
        probeBtn.disabled = false;
        probeBtn.textContent = "Probe Formats";
      }
    });

    downloadNowBtn.addEventListener("click", () => triggerDownload(true));
    openAppBtn.addEventListener("click", () => triggerDownload(false));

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
  });
})();
