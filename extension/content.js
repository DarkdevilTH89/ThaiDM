/**
 * ไทยDM (ThaiDM) Universal Floating Media Grabber Content Script
 * Detects multimedia on ANY website (streaming platforms, HLS .m3u8, DASH .mpd, HTML5 <video>/<audio>, embeds)
 * Shows a floating Royal Blue prompt with format count; clicking opens all formats for 1-click download.
 */

(() => {
  if (window.top !== window) return;
  if (globalThis.__thaidmUniversalGrabberLoaded) return;
  globalThis.__thaidmUniversalGrabberLoaded = true;

  const ext = globalThis.browser ?? globalThis.chrome;
  const HOST_ID = "thaidm-floating-grabber-host";

  const KNOWN_STREAMING_HOSTS = [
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
      group: "Video (up to 4K Max)",
      tag: "4K MAX",
      label: "Best Quality up to 4K (MP4)",
      formatSelector:
        "bestvideo[height<=2160][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=2160]+bestaudio/best[height<=2160][ext=mp4]/best[height<=2160]/best",
      outputFormat: "mp4",
      audioOnly: false,
    },
    {
      id: "best-mkv",
      group: "Video (up to 4K Max)",
      tag: "MKV",
      label: "Best Quality up to 4K (MKV)",
      formatSelector: "bestvideo[height<=2160]+bestaudio/best[height<=2160]/best",
      outputFormat: "mkv",
      audioOnly: false,
    },
    {
      id: "best-webm",
      group: "Video (up to 4K Max)",
      tag: "WEBM",
      label: "Best Quality up to 4K (WebM)",
      formatSelector:
        "bestvideo[height<=2160][ext=webm]+bestaudio[ext=webm]/bestvideo[height<=2160]+bestaudio/best[height<=2160]/best",
      outputFormat: "webm",
      audioOnly: false,
    },
    {
      id: "mp4-2160p",
      group: "Video Resolutions",
      tag: "4K",
      label: "4K 2160p (MP4)",
      formatSelector:
        "bestvideo[height<=2160][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=2160]+bestaudio/best[height<=2160]/best",
      outputFormat: "mp4",
      audioOnly: false,
    },
    {
      id: "mp4-1440p",
      group: "Video Resolutions",
      tag: "2K",
      label: "2K 1440p (MP4)",
      formatSelector:
        "bestvideo[height<=1440][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=1440]+bestaudio/best[height<=1440]/best",
      outputFormat: "mp4",
      audioOnly: false,
    },
    {
      id: "mp4-1080p",
      group: "Video Resolutions",
      tag: "1080p",
      label: "Full HD 1080p (MP4)",
      formatSelector:
        "bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=1080]+bestaudio/best[height<=1080]/best",
      outputFormat: "mp4",
      audioOnly: false,
    },
    {
      id: "mp4-720p",
      group: "Video Resolutions",
      tag: "720p",
      label: "HD 720p (MP4)",
      formatSelector:
        "bestvideo[height<=720][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=720]+bestaudio/best[height<=720]/best",
      outputFormat: "mp4",
      audioOnly: false,
    },
    {
      id: "mp4-480p",
      group: "Video Resolutions",
      tag: "480p",
      label: "SD 480p (MP4)",
      formatSelector:
        "bestvideo[height<=480][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=480]+bestaudio/best[height<=480]/best",
      outputFormat: "mp4",
      audioOnly: false,
    },
    {
      id: "mp4-360p",
      group: "Video Resolutions",
      tag: "360p",
      label: "Low 360p (MP4)",
      formatSelector:
        "bestvideo[height<=360][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=360]+bestaudio/best[height<=360]/best",
      outputFormat: "mp4",
      audioOnly: false,
    },
    {
      id: "audio-mp3-320",
      group: "Audio Only",
      tag: "MP3",
      label: "Audio — MP3 (320kbps High)",
      formatSelector: "bestaudio/best",
      outputFormat: "mp3",
      audioQuality: "320K",
      audioOnly: true,
    },
    {
      id: "audio-mp3",
      group: "Audio Only",
      tag: "MP3",
      label: "Audio — MP3 (192kbps Standard)",
      formatSelector: "bestaudio/best",
      outputFormat: "mp3",
      audioQuality: "192K",
      audioOnly: true,
    },
    {
      id: "audio-mp3-128",
      group: "Audio Only",
      tag: "MP3",
      label: "Audio — MP3 (128kbps Compact)",
      formatSelector: "bestaudio/best",
      outputFormat: "mp3",
      audioQuality: "128K",
      audioOnly: true,
    },
    {
      id: "audio-m4a",
      group: "Audio Only",
      tag: "M4A",
      label: "Audio — M4A (AAC)",
      formatSelector: "bestaudio[ext=m4a]/bestaudio/best",
      outputFormat: "m4a",
      audioQuality: "0",
      audioOnly: true,
    },
    {
      id: "audio-flac",
      group: "Audio Only",
      tag: "FLAC",
      label: "Audio — FLAC (Lossless)",
      formatSelector: "bestaudio/best",
      outputFormat: "flac",
      audioQuality: "0",
      audioOnly: true,
    },
    {
      id: "audio-wav",
      group: "Audio Only",
      tag: "WAV",
      label: "Audio — WAV (Uncompressed)",
      formatSelector: "bestaudio/best",
      outputFormat: "wav",
      audioQuality: "0",
      audioOnly: true,
    },
    {
      id: "audio-opus",
      group: "Audio Only",
      tag: "OPUS",
      label: "Audio — Opus",
      formatSelector: "bestaudio/best",
      outputFormat: "opus",
      audioQuality: "0",
      audioOnly: true,
    },
    {
      id: "direct-original",
      group: "Direct Stream",
      tag: "ORIG",
      label: "Original Stream / Direct File",
      formatSelector: null,
      outputFormat: null,
      audioOnly: false,
      directOriginal: true,
    },
  ];

  let dismissedForUrl = null;
  let lastUrl = window.location.href;
  let userDraggedPosition = null;
  let repositionRaf = null;
  let panelOpen = false;
  let sniffedMedia = [];
  let probedData = null;
  let probedForUrl = null;
  let probingNow = false;
  let selectedSourceUrl = null;
  let includeSubtitles = false;
  let uiRefs = null;

  function sendMessage(message) {
    return new Promise((resolve) => {
      try {
        const maybePromise = ext.runtime.sendMessage(message, (resp) => {
          if (ext.runtime?.lastError) {
            resolve({ ok: false, offline: true, message: ext.runtime.lastError.message });
          } else {
            resolve(resp);
          }
        });
        if (maybePromise && typeof maybePromise.then === "function") {
          maybePromise.then(resolve).catch((err) => resolve({ ok: false, message: String(err) }));
        }
      } catch (err) {
        resolve({ ok: false, message: String(err) });
      }
    });
  }

  function isHttpUrl(url) {
    return typeof url === "string" && (url.startsWith("http://") || url.startsWith("https://"));
  }

  function hostMatches(host, domain) {
    return host === domain || host.endsWith(`.${domain}`);
  }

  function isKnownStreamingPage(urlStr) {
    try {
      const u = new URL(urlStr);
      const host = u.hostname.toLowerCase();
      const path = u.pathname.toLowerCase();

      if (hostMatches(host, "youtube.com")) {
        return path.startsWith("/watch") || path.startsWith("/shorts/") || path.startsWith("/live/");
      }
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
      if (hostMatches(host, "twitch.tv") || hostMatches(host, "kick.com")) return path.length > 1;
      if (hostMatches(host, "rumble.com") || hostMatches(host, "odysee.com")) return path.length > 1;
      if (hostMatches(host, "soundcloud.com") || hostMatches(host, "bandcamp.com") || hostMatches(host, "mixcloud.com")) {
        return path.split("/").filter(Boolean).length >= 2;
      }
      if (hostMatches(host, "reddit.com")) return path.includes("/comments/");
      return KNOWN_STREAMING_HOSTS.some((d) => hostMatches(host, d)) && path.length > 1;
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
      for (const el of root.querySelectorAll("*")) {
        if (el.id === HOST_ID) continue;
        if (el.shadowRoot) {
          collectMediaElements(el.shadowRoot, depth + 1, out);
        }
      }
    } catch {
      // Ignore cross-origin / DOM errors
    }
    return out;
  }

  function findActiveVideoOrEmbed() {
    const { videos, iframes } = collectMediaElements();
    let best = null;
    let bestArea = 0;

    for (const v of videos) {
      const rect = v.getBoundingClientRect();
      if (rect.width < 160 || rect.height < 100) continue;
      if (rect.bottom < 0 || rect.top > window.innerHeight) continue;
      const hasMedia =
        Boolean(v.currentSrc || v.src || v.querySelector("source[src]")) ||
        v.readyState > 0 ||
        !v.paused;
      if (!hasMedia && rect.width < 300) continue;
      const area = rect.width * rect.height;
      if (area > bestArea) {
        bestArea = area;
        best = v;
      }
    }
    if (best) return best;

    for (const f of iframes) {
      const src = f.getAttribute("src") || "";
      if (!EMBED_PLAYER_PATTERNS.some((re) => re.test(src))) continue;
      const rect = f.getBoundingClientRect();
      if (rect.width < 220 || rect.height < 140) continue;
      if (rect.bottom < 0 || rect.top > window.innerHeight) continue;
      const area = rect.width * rect.height;
      if (area > bestArea) {
        bestArea = area;
        best = f;
      }
    }
    return best;
  }

  function collectDomMediaSources() {
    const { videos, audios, iframes } = collectMediaElements();
    const sources = [];
    const seen = new Set();

    const pushSource = (url, kind, badge, label, isMedia) => {
      if (!isHttpUrl(url) || seen.has(url)) return;
      seen.add(url);
      sources.push({ url, kind, badge, label, is_media: isMedia, sizeText: "" });
    };

    for (const v of videos) {
      const rect = v.getBoundingClientRect();
      if (rect.width < 120 && rect.height < 80 && v.paused) continue;
      const candidateUrls = [v.currentSrc, v.src, ...Array.from(v.querySelectorAll("source")).map((s) => s.src)];
      for (const u of candidateUrls) {
        if (isHttpUrl(u)) {
          const isManifest = /\.(m3u8|mpd)(\?|$)/i.test(u);
          pushSource(
            u,
            isManifest ? "hls" : "video",
            isManifest ? "HLS" : "VIDEO",
            document.title ? `${document.title.slice(0, 42)} (HTML5 Video)` : "HTML5 Video Stream",
            isManifest
          );
        }
      }
    }

    for (const a of audios) {
      const candidateUrls = [a.currentSrc, a.src, ...Array.from(a.querySelectorAll("source")).map((s) => s.src)];
      for (const u of candidateUrls) {
        if (isHttpUrl(u)) {
          pushSource(
            u,
            "audio",
            "AUDIO",
            document.title ? `${document.title.slice(0, 42)} (HTML5 Audio)` : "HTML5 Audio Stream",
            false
          );
        }
      }
    }

    for (const f of iframes) {
      const src = f.src || "";
      const rect = f.getBoundingClientRect();
      if (rect.width < 220 || rect.height < 140) continue;
      if (isHttpUrl(src) && EMBED_PLAYER_PATTERNS.some((re) => re.test(src))) {
        let host = "Embedded Player";
        try {
          host = new URL(src).hostname.replace(/^www\./, "");
        } catch {
          // ignore
        }
        pushSource(src, "embed", "EMBED", `Embedded Player (${host})`, true);
      }
    }

    return sources;
  }

  function hasActiveDomMedia() {
    const { videos, audios, iframes } = collectMediaElements();
    for (const v of videos) {
      const rect = v.getBoundingClientRect();
      const loaded = v.readyState > 0 || !v.paused || Boolean(v.currentSrc || v.src || v.querySelector("source[src]"));
      if (loaded && ((rect.width >= 160 && rect.height >= 100) || !v.paused)) return true;
    }
    for (const a of audios) {
      if (!a.paused || a.readyState >= 2 || Boolean(a.currentSrc || a.src)) return true;
    }
    for (const f of iframes) {
      const rect = f.getBoundingClientRect();
      const src = f.getAttribute("src") || "";
      if (rect.width >= 220 && rect.height >= 140 && EMBED_PLAYER_PATTERNS.some((re) => re.test(src))) {
        return true;
      }
    }
    return false;
  }

  function buildMediaSourcesList() {
    const list = [];
    const seen = new Set();
    const pageUrl = window.location.href;
    const isKnown = isKnownStreamingPage(pageUrl);
    const domSources = collectDomMediaSources();

    if (isHttpUrl(pageUrl) && (isKnown || sniffedMedia.length > 0 || domSources.length > 0 || hasActiveDomMedia())) {
      const cleanTitle = (document.title || "Current Page Media").trim().slice(0, 52);
      list.push({
        url: pageUrl,
        kind: "page",
        badge: isKnown ? "SITE" : "PAGE",
        label: cleanTitle,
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
    if (isKnownStreamingPage(window.location.href)) return sources[0];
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

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function removePill() {
    const existing = document.getElementById(HOST_ID);
    if (existing) existing.remove();
    uiRefs = null;
    panelOpen = false;
  }

  function positionPill(hostEl) {
    if (!hostEl) return;
    if (userDraggedPosition) {
      const maxLeft = Math.max(8, window.innerWidth - 260);
      const maxTop = Math.max(8, window.innerHeight - 50);
      hostEl.style.left = `${Math.min(Math.max(8, userDraggedPosition.left), maxLeft)}px`;
      hostEl.style.top = `${Math.min(Math.max(8, userDraggedPosition.top), maxTop)}px`;
      hostEl.style.right = "auto";
      return;
    }

    const mediaEl = findActiveVideoOrEmbed();
    if (mediaEl) {
      const rect = mediaEl.getBoundingClientRect();
      const top = Math.max(12, Math.min(rect.top + 12, window.innerHeight - 60));
      const right = Math.max(12, Math.min(window.innerWidth - rect.right + 12, window.innerWidth - 260));
      hostEl.style.top = `${top}px`;
      hostEl.style.right = `${Math.max(12, right)}px`;
      hostEl.style.left = "auto";
    } else {
      hostEl.style.top = "72px";
      hostEl.style.right = "20px";
      hostEl.style.left = "auto";
    }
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
    const targetUrl = chosen?.url || window.location.href;
    if (!force && probedForUrl === targetUrl && probedData) return;

    probingNow = true;
    uiRefs.probeBtn.disabled = true;
    uiRefs.probeBtn.textContent = "Probing...";
    try {
      const res = await sendMessage({
        type: "PROBE_MEDIA",
        payload: { url: targetUrl, referrer: window.location.href },
      });
      if (res?.ok && res.result) {
        probedData = res.result;
        probedForUrl = targetUrl;
        renderOptionsPanel();
      } else if (force) {
        setStatus(
          res?.offline
            ? "ไทยDM desktop app is offline. Launch ไทยDM first."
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
    const chosenSource =
      sources.find((s) => s.url === selectedSourceUrl) || getBestDefaultSource(sources);
    const targetUrl = chosenSource?.url || window.location.href;

    const isDirectOriginal = Boolean(fmt?.directOriginal);
    const isMedia = isDirectOriginal
      ? Boolean(chosenSource?.kind === "hls" || chosenSource?.kind === "dash" || chosenSource?.kind === "page")
      : true;

    const cleanTitle = (probedData?.title || document.title || "").trim().slice(0, 90);
    const suggestedFilename =
      cleanTitle && fmt?.outputFormat ? `${cleanTitle}.${fmt.outputFormat}` : undefined;

    setStatus(
      autoStart ? `Starting "${fmt.label}" in ไทยDM...` : "Opening in ไทยDM...",
      ""
    );

    const res = await sendMessage({
      type: "SEND_TO_THAIDM",
      payload: {
        url: targetUrl,
        filename: suggestedFilename,
        referrer: chosenSource?.referrer || window.location.href,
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
      setStatus(
        autoStart ? `Download started: ${fmt.label} ✓` : "Opened in ไทยDM ✓",
        "ok"
      );
      window.setTimeout(() => {
        uiRefs?.pill?.classList.remove("success");
      }, 2400);
    } else {
      uiRefs.pill.classList.add("offline");
      setStatus(
        res?.offline
          ? "ไทยDM desktop app is offline. Please open ไทยDM first."
          : res?.message || "Failed to start download.",
        "err"
      );
      window.setTimeout(() => {
        uiRefs?.pill?.classList.remove("offline");
      }, 2800);
    }
  }

  function renderOptionsPanel() {
    if (!uiRefs) return;
    const sources = buildMediaSourcesList();
    const formats = getActiveFormatsList();

    // Show the number of available formats right on the floating pill badge!
    uiRefs.countBadge.textContent = String(formats.length);
    uiRefs.countBadge.style.display = "inline-flex";

    if (!selectedSourceUrl || !sources.some((s) => s.url === selectedSourceUrl)) {
      const best = getBestDefaultSource(sources);
      selectedSourceUrl = best ? best.url : window.location.href;
    }

    if (sources.length > 1) {
      uiRefs.sourceWrap.style.display = "flex";
      uiRefs.sourceSelect.innerHTML = sources
        .map((s) => {
          const meta = s.sizeText ? ` [${s.sizeText}]` : "";
          return `<option value="${escapeHtml(s.url)}">${escapeHtml(`[${s.badge}] ${s.label}${meta}`)}</option>`;
        })
        .join("");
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

    // Build clickable 1-click format list with file sizes
    uiRefs.formatList.innerHTML = formats
      .map(
        (f, idx) => `
          <button class="fmt-item ${f.audioOnly ? "is-audio" : ""}" type="button" data-idx="${idx}" title="Click to start downloading ${escapeHtml(f.label)}">
            <span class="fmt-tag">${escapeHtml(f.tag)}</span>
            <span class="fmt-label">${escapeHtml(f.label)}</span>
            ${f.sizeText ? `<span class="fmt-size">${escapeHtml(f.sizeText)}</span>` : ""}
            <span class="fmt-dl" aria-hidden="true">↓</span>
          </button>
        `
      )
      .join("");

    uiRefs.panel.style.display = panelOpen ? "block" : "none";
    uiRefs.chevron.style.transform = panelOpen ? "rotate(180deg)" : "rotate(0deg)";
  }

  function createPill() {
    if (document.getElementById(HOST_ID)) return;

    const host = document.createElement("div");
    host.id = HOST_ID;
    host.style.position = "fixed";
    host.style.zIndex = "2147483646";
    host.style.top = "72px";
    host.style.right = "20px";
    host.style.pointerEvents = "auto";

    const shadow = host.attachShadow({ mode: "open" });

    shadow.innerHTML = `
      <style>
        :host {
          all: initial;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Noto Sans Thai", sans-serif;
        }
        * { box-sizing: border-box; }
        .wrap {
          display: flex;
          flex-direction: column;
          align-items: flex-end;
          gap: 6px;
        }
        .pill {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          padding: 6px 9px 6px 11px;
          border-radius: 999px;
          border: 1px solid rgba(253, 224, 71, 0.85);
          background: linear-gradient(180deg, #ef4444 0%, #dc2626 48%, #b91c1c 52%, #991b1b 100%);
          box-shadow:
            inset 0 1px 0 rgba(254, 249, 195, 0.55),
            0 6px 22px rgba(153, 27, 27, 0.48);
          color: #fffbeb;
          font-size: 12px;
          font-weight: 700;
          letter-spacing: 0.01em;
          cursor: pointer;
          user-select: none;
          opacity: 0.96;
          transition: opacity 0.15s ease, transform 0.15s ease, box-shadow 0.15s ease;
        }
        .pill:hover {
          opacity: 1;
          box-shadow:
            inset 0 1px 0 rgba(254, 249, 195, 0.75),
            0 8px 26px rgba(185, 28, 28, 0.6);
        }
        .pill.dragging {
          cursor: grabbing;
          opacity: 1;
          transform: scale(1.02);
        }
        .pill.success {
          background: linear-gradient(180deg, #10b981 0%, #059669 52%, #047857 100%);
          border-color: rgba(167, 243, 208, 0.85);
        }
        .pill.offline {
          background: linear-gradient(180deg, #64748b 0%, #475569 52%, #334155 100%);
          border-color: rgba(203, 213, 225, 0.75);
        }
        .action-btn {
          all: unset;
          display: inline-flex;
          align-items: center;
          gap: 6px;
          cursor: pointer;
          color: inherit;
          font: inherit;
          line-height: 1;
        }
        .count-badge {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          min-width: 20px;
          height: 18px;
          padding: 0 5px;
          border-radius: 999px;
          background: linear-gradient(180deg, #fde047 0%, #eab308 100%);
          font-size: 10.5px;
          font-weight: 800;
          color: #7f1d1d;
          box-shadow: 0 1px 3px rgba(0, 0, 0, 0.25);
        }
        .icon { width: 14px; height: 14px; flex-shrink: 0; }
        .chevron { width: 13px; height: 13px; transition: transform 0.16s ease; }
        .close-btn {
          all: unset;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 17px;
          height: 17px;
          border-radius: 999px;
          color: rgba(219, 234, 254, 0.92);
          font-size: 14px;
          line-height: 1;
          cursor: pointer;
        }
        .close-btn:hover { background: rgba(255, 255, 255, 0.22); color: #ffffff; }
        .panel {
          display: none;
          width: 332px;
          max-width: calc(100vw - 24px);
          border-radius: 12px;
          border: 1px solid #f59e0b;
          background: #ffffff;
          color: #0f172a;
          box-shadow: 0 18px 40px rgba(127, 29, 29, 0.35);
          overflow: hidden;
          font-size: 12px;
        }
        .panel-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          padding: 9px 12px;
          background: linear-gradient(180deg, #ef4444 0%, #dc2626 50%, #991b1b 100%);
          color: #fffbeb;
        }
        .panel-title { font-size: 12px; font-weight: 700; }
        .probe-btn {
          all: unset;
          padding: 3px 8px;
          border-radius: 6px;
          background: rgba(255, 255, 255, 0.2);
          border: 1px solid rgba(255, 255, 255, 0.35);
          color: #ffffff;
          font-size: 10.5px;
          font-weight: 600;
          cursor: pointer;
        }
        .probe-btn:hover { background: rgba(255, 255, 255, 0.32); }
        .probe-btn:disabled { opacity: 0.6; cursor: wait; }
        .panel-body {
          padding: 10px 10px 10px;
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
        .probe-summary {
          display: none;
          padding: 6px 8px;
          border-radius: 6px;
          background: #eff6ff;
          border: 1px solid #bfdbfe;
          color: #1e3a8a;
          font-size: 11px;
          font-weight: 600;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .field {
          display: none;
          flex-direction: column;
          gap: 3px;
        }
        .field label {
          font-size: 10px;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.03em;
          color: #475569;
        }
        .field select {
          width: 100%;
          padding: 5px 7px;
          border-radius: 7px;
          border: 1px solid #cbd5e1;
          background: #f8fafc;
          color: #0f172a;
          font-size: 11px;
          font-weight: 600;
          outline: none;
        }
        .hint {
          font-size: 10.5px;
          color: #64748b;
          padding: 0 2px;
        }
        .fmt-list {
          display: flex;
          flex-direction: column;
          gap: 4px;
          max-height: 270px;
          overflow-y: auto;
          padding-right: 2px;
        }
        .fmt-item {
          all: unset;
          display: flex;
          align-items: center;
          gap: 8px;
          width: 100%;
          padding: 7px 9px;
          border-radius: 8px;
          border: 1px solid #e2e8f0;
          background: #f8fafc;
          color: #0f172a;
          font-size: 11.5px;
          font-weight: 600;
          cursor: pointer;
          transition: background 0.12s ease, border-color 0.12s ease, color 0.12s ease;
        }
        .fmt-item:hover {
          background: #fef2f2;
          border-color: #ef4444;
          color: #991b1b;
        }
        .fmt-item:active {
          background: #fee2e2;
        }
        .fmt-tag {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          min-width: 48px;
          padding: 2px 5px;
          border-radius: 5px;
          background: linear-gradient(180deg, #dc2626 0%, #991b1b 100%);
          color: #fef08a;
          font-size: 9.5px;
          font-weight: 800;
          letter-spacing: 0.02em;
          flex-shrink: 0;
        }
        .fmt-item.is-audio .fmt-tag {
          background: linear-gradient(180deg, #b45309 0%, #78350f 100%);
          color: #fef9c3;
        }
        .fmt-label {
          flex: 1;
          min-width: 0;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .fmt-size {
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
          font-size: 10.5px;
          font-weight: 700;
          color: #b45309;
          flex-shrink: 0;
        }
        .fmt-dl {
          font-size: 13px;
          font-weight: 800;
          color: #dc2626;
          flex-shrink: 0;
        }
        .footer-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          padding-top: 4px;
          border-top: 1px solid #e2e8f0;
        }
        .check-row {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          font-size: 11px;
          color: #334155;
          cursor: pointer;
        }
        .check-row input { margin: 0; accent-color: #2563eb; }
        .open-link {
          all: unset;
          font-size: 11px;
          font-weight: 700;
          color: #1d4ed8;
          cursor: pointer;
        }
        .open-link:hover { text-decoration: underline; }
        .status {
          display: none;
          padding: 6px 8px;
          border-radius: 6px;
          font-size: 11px;
          font-weight: 600;
          background: #f1f5f9;
          color: #334155;
        }
        .status.ok { background: #ecfdf5; color: #047857; border: 1px solid #a7f3d0; }
        .status.err { background: #fef2f2; color: #b91c1c; border: 1px solid #fecaca; }
      </style>
      <div class="wrap">
        <div class="pill" id="thaidm-pill" title="Click to choose a format &amp; download · drag to move">
          <button class="action-btn" id="thaidm-toggle-btn" type="button">
            <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M12 3v12"></path>
              <path d="m7 11 5 5 5-5"></path>
              <path d="M5 20h14"></path>
            </svg>
            <span id="thaidm-label">Download with ไทยDM</span>
            <span class="count-badge" id="thaidm-count">17</span>
            <svg class="chevron" id="thaidm-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="m6 9 6 6 6-6"></path>
            </svg>
          </button>
          <button class="close-btn" id="thaidm-close-btn" type="button" title="Hide on this page" aria-label="Hide">&times;</button>
        </div>

        <div class="panel" id="thaidm-panel">
          <div class="panel-head">
            <span class="panel-title">Choose format to download (ไทยDM)</span>
            <button class="probe-btn" id="thaidm-probe-btn" type="button" title="Refresh detected formats from ไทยDM">Refresh</button>
          </div>
          <div class="panel-body">
            <div class="probe-summary" id="thaidm-probe-summary"></div>

            <div class="field" id="thaidm-source-wrap">
              <label for="thaidm-source">Media Stream</label>
              <select id="thaidm-source"></select>
            </div>

            <div class="hint">Click any format below to start downloading immediately:</div>
            <div class="fmt-list" id="thaidm-format-list"></div>

            <div class="footer-row">
              <label class="check-row">
                <input type="checkbox" id="thaidm-subs" />
                <span>Include Subtitles</span>
              </label>
              <button class="open-link" id="thaidm-open-app" type="button">Open in ไทยDM…</button>
            </div>

            <div class="status" id="thaidm-status"></div>
          </div>
        </div>
      </div>
    `;

    const pill = shadow.getElementById("thaidm-pill");
    const toggleBtn = shadow.getElementById("thaidm-toggle-btn");
    const closeBtn = shadow.getElementById("thaidm-close-btn");
    const countBadge = shadow.getElementById("thaidm-count");
    const chevron = shadow.getElementById("thaidm-chevron");
    const panel = shadow.getElementById("thaidm-panel");
    const probeBtn = shadow.getElementById("thaidm-probe-btn");
    const probeSummary = shadow.getElementById("thaidm-probe-summary");
    const sourceWrap = shadow.getElementById("thaidm-source-wrap");
    const sourceSelect = shadow.getElementById("thaidm-source");
    const formatList = shadow.getElementById("thaidm-format-list");
    const subsCheck = shadow.getElementById("thaidm-subs");
    const openAppBtn = shadow.getElementById("thaidm-open-app");
    const statusEl = shadow.getElementById("thaidm-status");

    uiRefs = {
      pill,
      countBadge,
      chevron,
      panel,
      probeBtn,
      probeSummary,
      sourceWrap,
      sourceSelect,
      formatList,
      subsCheck,
      openAppBtn,
      statusEl,
    };

    // Drag handling — NEVER capture pointer on pointerdown so clicks always fire cleanly!
    let pointerDown = false;
    let didDrag = false;
    let activePointerId = null;
    let startX = 0;
    let startY = 0;
    let originLeft = 0;
    let originTop = 0;

    pill.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      if (e.composedPath().includes(closeBtn)) return;
      pointerDown = true;
      didDrag = false;
      activePointerId = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
      const rect = host.getBoundingClientRect();
      originLeft = rect.left;
      originTop = rect.top;
    });

    window.addEventListener("pointermove", (e) => {
      if (!pointerDown || e.pointerId !== activePointerId) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (!didDrag && Math.hypot(dx, dy) > 6) {
        didDrag = true;
        pill.classList.add("dragging");
      }
      if (didDrag) {
        userDraggedPosition = { left: originLeft + dx, top: originTop + dy };
        positionPill(host);
      }
    });

    const endDrag = (e) => {
      if (!pointerDown || e.pointerId !== activePointerId) return;
      pointerDown = false;
      activePointerId = null;
      pill.classList.remove("dragging");
    };
    window.addEventListener("pointerup", endDrag);
    window.addEventListener("pointercancel", endDrag);

    toggleBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (didDrag) {
        didDrag = false;
        return;
      }
      panelOpen = !panelOpen;
      renderOptionsPanel();
      if (panelOpen) {
        runAutoProbe(false);
      }
    });

    closeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      dismissedForUrl = window.location.href;
      removePill();
    });

    sourceSelect.addEventListener("change", () => {
      selectedSourceUrl = sourceSelect.value;
      probedData = null;
      probedForUrl = null;
      renderOptionsPanel();
      runAutoProbe(false);
    });

    formatList.addEventListener("click", (e) => {
      const btn = e.target.closest(".fmt-item");
      if (!btn) return;
      const idx = Number.parseInt(btn.dataset.idx, 10);
      const formats = getActiveFormatsList();
      if (Number.isFinite(idx) && formats[idx]) {
        downloadFormat(formats[idx], true);
      }
    });

    subsCheck.addEventListener("change", () => {
      includeSubtitles = subsCheck.checked;
    });

    probeBtn.addEventListener("click", () => runAutoProbe(true));

    openAppBtn.addEventListener("click", () => {
      const formats = getActiveFormatsList();
      downloadFormat(formats[0], false);
    });

    document.documentElement.appendChild(host);
    positionPill(host);
    renderOptionsPanel();
  }

  function shouldShowGrabber() {
    if (sniffedMedia.length > 0) return true;
    if (isKnownStreamingPage(window.location.href)) return true;
    if (hasActiveDomMedia()) return true;
    return false;
  }

  function syncPill() {
    const currentUrl = window.location.href;
    if (currentUrl !== lastUrl) {
      lastUrl = currentUrl;
      dismissedForUrl = null;
      userDraggedPosition = null;
      probedData = null;
      probedForUrl = null;
      selectedSourceUrl = null;
      panelOpen = false;
      sniffedMedia = [];
      refreshSniffedMedia();
    }

    if (dismissedForUrl === currentUrl) {
      removePill();
      return;
    }

    if (shouldShowGrabber()) {
      createPill();
      const host = document.getElementById(HOST_ID);
      if (host) {
        positionPill(host);
        if (!panelOpen) {
          renderOptionsPanel();
        }
      }
    } else if (!panelOpen) {
      removePill();
    }
  }

  async function refreshSniffedMedia() {
    const res = await sendMessage({ type: "GET_TAB_MEDIA" });
    if (res?.ok && Array.isArray(res.items)) {
      sniffedMedia = res.items;
      if (sniffedMedia.length > 0 && dismissedForUrl !== window.location.href) {
        createPill();
        renderOptionsPanel();
      }
    }
  }

  function scheduleReposition() {
    if (repositionRaf) return;
    repositionRaf = window.requestAnimationFrame(() => {
      repositionRaf = null;
      const host = document.getElementById(HOST_ID);
      if (host) positionPill(host);
    });
  }

  if (ext.runtime?.onMessage) {
    ext.runtime.onMessage.addListener((msg) => {
      if (msg?.type === "MEDIA_DETECTED" && Array.isArray(msg.items)) {
        sniffedMedia = msg.items;
        if (dismissedForUrl !== window.location.href) {
          createPill();
          renderOptionsPanel();
        }
      }
    });
  }

  refreshSniffedMedia();
  syncPill();
  window.setInterval(syncPill, 1500);
  window.addEventListener("resize", scheduleReposition, { passive: true });
  window.addEventListener("scroll", scheduleReposition, { passive: true });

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
      sendMessage({
        type: "SEND_TO_THAIDM",
        payload: {
          url: magnetHref,
          referrer: window.location.href,
          is_media: false,
        },
      }).then((res) => {
        if (res?.offline) {
          // Fallback to OS handler if ไทยDM bridge is offline
          window.location.href = magnetHref;
        }
      });
    },
    true
  );

  // Instant detection when streaming players dynamically inject <video>/<audio>/<iframe>
  let mutationTimer = null;
  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      for (const node of m.addedNodes) {
        if (node.nodeType !== 1) continue;
        const tag = node.tagName;
        if (tag === "VIDEO" || tag === "AUDIO" || tag === "IFRAME" || node.querySelector?.("video,audio,iframe")) {
          if (!mutationTimer) {
            mutationTimer = window.setTimeout(() => {
              mutationTimer = null;
              syncPill();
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
})();
