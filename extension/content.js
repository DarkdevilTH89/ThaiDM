/**
 * ไทยDM (ThaiDM) Universal Floating Media Grabber Content Script
 * Detects multimedia on ANY website (streaming platforms, HLS .m3u8, DASH .mpd, HTML5 <video>/<audio>, embeds)
 * and shows a subtle, draggable glossy Royal Blue prompt with a wide range of download options.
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

  let dismissedForUrl = null;
  let lastUrl = window.location.href;
  let userDraggedPosition = null; // { left, top }
  let repositionRaf = null;
  let panelOpen = false;
  let sniffedMedia = [];
  let probedData = null;
  let selectedSourceUrl = null;
  let selectedFormatId = "best-mp4";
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
      // Ignore cross-origin / DOM access errors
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
      if (loaded && (rect.width >= 160 && rect.height >= 100 || !v.paused)) return true;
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

    // Always include current page URL when it's a known streaming platform or has media on page
    if (isHttpUrl(pageUrl) && (isKnown || sniffedMedia.length > 0 || domSources.length > 0 || hasActiveDomMedia())) {
      const cleanTitle = (document.title || "Current Page Media").trim().slice(0, 52);
      list.push({
        url: pageUrl,
        kind: "page",
        badge: isKnown ? "SITE" : "PAGE",
        label: `${cleanTitle}`,
        is_media: true,
        sizeText: "yt-dlp",
      });
      seen.add(pageUrl);
    }

    // Add network-sniffed HLS/DASH/Video/Audio streams (highest priority for non-YouTube streaming sites!)
    for (const item of sniffedMedia) {
      if (!isHttpUrl(item.url) || seen.has(item.url)) continue;
      seen.add(item.url);
      list.push(item);
    }

    // Add DOM-discovered direct video/audio/embed sources
    for (const item of domSources) {
      if (!isHttpUrl(item.url) || seen.has(item.url)) continue;
      seen.add(item.url);
      list.push(item);
    }

    return list;
  }

  function getBestDefaultSource(sources) {
    if (!sources.length) return null;
    const pageUrl = window.location.href;
    // On known streaming sites (YouTube, TikTok, Vimeo, Twitch, etc.), yt-dlp on the page URL is best
    if (isKnownStreamingPage(pageUrl)) {
      return sources[0];
    }
    // On generic/other streaming websites, prefer sniffed HLS (.m3u8) or DASH (.mpd) or direct video stream first!
    const hlsOrDash = sources.find((s) => s.kind === "hls" || s.kind === "dash");
    if (hlsOrDash) return hlsOrDash;
    const directVideo = sources.find((s) => s.kind === "video");
    if (directVideo) return directVideo;
    const embed = sources.find((s) => s.kind === "embed");
    if (embed) return embed;
    const directAudio = sources.find((s) => s.kind === "audio");
    if (directAudio) return directAudio;
    return sources[0];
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
      const right = Math.max(12, window.innerWidth - rect.right + 12);
      hostEl.style.top = `${top}px`;
      hostEl.style.right = `${right}px`;
      hostEl.style.left = "auto";
    } else {
      hostEl.style.top = "72px";
      hostEl.style.right = "20px";
      hostEl.style.left = "auto";
    }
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

  function renderOptionsPanel() {
    if (!uiRefs) return;
    const sources = buildMediaSourcesList();
    const streamCount = Math.max(1, sources.length);
    uiRefs.countBadge.textContent = String(streamCount);
    uiRefs.countBadge.style.display = streamCount > 1 ? "inline-flex" : "none";

    if (!selectedSourceUrl || !sources.some((s) => s.url === selectedSourceUrl)) {
      const best = getBestDefaultSource(sources);
      selectedSourceUrl = best ? best.url : window.location.href;
    }

    // Populate media sources dropdown
    uiRefs.sourceSelect.innerHTML = sources
      .map((s) => {
        const meta = s.sizeText ? ` [${s.sizeText}]` : "";
        const text = `[${s.badge}] ${s.label}${meta}`;
        return `<option value="${escapeHtml(s.url)}">${escapeHtml(text)}</option>`;
      })
      .join("");
    uiRefs.sourceSelect.value = selectedSourceUrl;

    // Populate formats dropdown
    if (probedData?.formats?.length) {
      uiRefs.formatSelect.innerHTML = probedData.formats
        .map((f) => `<option value="${escapeHtml(f.id)}">${escapeHtml(f.label)}</option>`)
        .join("");
      if (probedData.formats.some((f) => f.id === selectedFormatId)) {
        uiRefs.formatSelect.value = selectedFormatId;
      } else {
        selectedFormatId = probedData.formats[0].id;
        uiRefs.formatSelect.value = selectedFormatId;
      }
      const dur = formatDuration(probedData.durationSeconds);
      uiRefs.probeSummary.textContent = `${probedData.title || "Media detected"}${dur ? ` (${dur})` : ""}`;
      uiRefs.probeSummary.style.display = "block";
    } else {
      uiRefs.formatSelect.innerHTML = DEFAULT_FORMAT_PRESETS.map(
        (grp) =>
          `<optgroup label="${escapeHtml(grp.group)}">${grp.items
            .map((f) => `<option value="${escapeHtml(f.id)}">${escapeHtml(f.label)}</option>`)
            .join("")}</optgroup>`
      ).join("");
      uiRefs.formatSelect.value = selectedFormatId;
      uiRefs.probeSummary.style.display = "none";
    }

    uiRefs.panel.style.display = panelOpen ? "block" : "none";
    uiRefs.chevron.style.transform = panelOpen ? "rotate(180deg)" : "rotate(0deg)";
  }

  function setStatus(text, kind = "") {
    if (!uiRefs) return;
    uiRefs.statusEl.textContent = text;
    uiRefs.statusEl.className = kind ? `status ${kind}` : "status";
    uiRefs.statusEl.style.display = text ? "block" : "none";
  }

  async function triggerDownload(autoStart) {
    if (!uiRefs) return;
    const sources = buildMediaSourcesList();
    const chosenSource =
      sources.find((s) => s.url === selectedSourceUrl) || getBestDefaultSource(sources);
    const targetUrl = chosenSource?.url || window.location.href;
    const fmt = findFormatOptionById(selectedFormatId);

    const isDirectOriginal = Boolean(fmt?.directOriginal);
    const isMedia = isDirectOriginal
      ? Boolean(chosenSource?.kind === "hls" || chosenSource?.kind === "dash" || chosenSource?.kind === "page")
      : true;

    const cleanTitle = (probedData?.title || document.title || "").trim().slice(0, 90);
    const suggestedFilename =
      cleanTitle && fmt?.outputFormat ? `${cleanTitle}.${fmt.outputFormat}` : undefined;

    uiRefs.downloadNowBtn.disabled = true;
    uiRefs.openAppBtn.disabled = true;
    setStatus(autoStart ? "Starting download in ไทยDM..." : "Opening in ไทยDM...");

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

    uiRefs.downloadNowBtn.disabled = false;
    uiRefs.openAppBtn.disabled = false;

    if (res?.ok) {
      uiRefs.pill.classList.add("success");
      setStatus(res.message || "Sent to ไทยDM ✓", "ok");
      window.setTimeout(() => {
        uiRefs?.pill?.classList.remove("success");
      }, 2400);
    } else {
      uiRefs.pill.classList.add("offline");
      setStatus(
        res?.offline ? "ไทยDM desktop app is offline. Launch ไทยDM first." : res?.message || "Send failed.",
        "err"
      );
      window.setTimeout(() => {
        uiRefs?.pill?.classList.remove("offline");
      }, 2600);
    }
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
          border: 1px solid rgba(147, 197, 253, 0.78);
          background: linear-gradient(180deg, #3b82f6 0%, #2563eb 48%, #1e40af 52%, #1d4ed8 100%);
          box-shadow:
            inset 0 1px 0 rgba(255, 255, 255, 0.44),
            0 6px 20px rgba(15, 23, 42, 0.4);
          color: #ffffff;
          font-size: 12px;
          font-weight: 600;
          letter-spacing: 0.01em;
          cursor: grab;
          user-select: none;
          opacity: 0.94;
          transition: opacity 0.16s ease, transform 0.16s ease, box-shadow 0.16s ease;
        }
        .pill:hover {
          opacity: 1;
          box-shadow:
            inset 0 1px 0 rgba(255, 255, 255, 0.55),
            0 8px 24px rgba(30, 64, 175, 0.48);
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
          display: none;
          align-items: center;
          justify-content: center;
          min-width: 17px;
          height: 17px;
          padding: 0 5px;
          border-radius: 999px;
          background: rgba(255, 255, 255, 0.24);
          font-size: 10px;
          font-weight: 700;
          color: #ffffff;
        }
        .icon {
          width: 14px;
          height: 14px;
          flex-shrink: 0;
        }
        .chevron {
          width: 13px;
          height: 13px;
          transition: transform 0.16s ease;
        }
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
        .close-btn:hover {
          background: rgba(255, 255, 255, 0.22);
          color: #ffffff;
        }
        .panel {
          display: none;
          width: 318px;
          border-radius: 12px;
          border: 1px solid #93c5fd;
          background: #ffffff;
          color: #0f172a;
          box-shadow: 0 16px 36px rgba(15, 23, 42, 0.35);
          overflow: hidden;
          font-size: 12px;
        }
        .panel-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 9px 12px;
          background: linear-gradient(180deg, #3b82f6 0%, #2563eb 50%, #1e40af 100%);
          color: #ffffff;
        }
        .panel-title {
          font-size: 12px;
          font-weight: 700;
        }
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
          padding: 11px 12px 12px;
          display: flex;
          flex-direction: column;
          gap: 9px;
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
          display: flex;
          flex-direction: column;
          gap: 4px;
        }
        .field label {
          font-size: 10.5px;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.03em;
          color: #475569;
        }
        .field select {
          width: 100%;
          padding: 6px 8px;
          border-radius: 7px;
          border: 1px solid #cbd5e1;
          background: #f8fafc;
          color: #0f172a;
          font-size: 11.5px;
          font-weight: 600;
          outline: none;
        }
        .field select:focus {
          border-color: #2563eb;
          background: #ffffff;
        }
        .check-row {
          display: flex;
          align-items: center;
          gap: 6px;
          font-size: 11.5px;
          color: #334155;
          cursor: pointer;
        }
        .check-row input {
          margin: 0;
          accent-color: #2563eb;
        }
        .actions {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 7px;
          padding-top: 2px;
        }
        .btn-primary {
          border: 1px solid #1d4ed8;
          border-radius: 8px;
          padding: 7px 10px;
          background: linear-gradient(180deg, #3b82f6 0%, #2563eb 50%, #1e40af 100%);
          color: #ffffff;
          font-size: 11.5px;
          font-weight: 700;
          cursor: pointer;
        }
        .btn-primary:hover { opacity: 0.94; }
        .btn-primary:disabled { opacity: 0.55; cursor: not-allowed; }
        .btn-secondary {
          border: 1px solid #cbd5e1;
          border-radius: 8px;
          padding: 7px 10px;
          background: #f1f5f9;
          color: #1e293b;
          font-size: 11.5px;
          font-weight: 600;
          cursor: pointer;
        }
        .btn-secondary:hover { background: #e2e8f0; }
        .btn-secondary:disabled { opacity: 0.55; cursor: not-allowed; }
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
        <div class="pill" id="thaidm-pill" title="Click to choose download options · drag to move">
          <button class="action-btn" id="thaidm-toggle-btn" type="button">
            <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M12 3v12"></path>
              <path d="m7 11 5 5 5-5"></path>
              <path d="M5 20h14"></path>
            </svg>
            <span id="thaidm-label">Download media? · ไทยDM</span>
            <span class="count-badge" id="thaidm-count">1</span>
            <svg class="chevron" id="thaidm-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="m6 9 6 6 6-6"></path>
            </svg>
          </button>
          <button class="close-btn" id="thaidm-close-btn" type="button" title="Hide on this page" aria-label="Hide">&times;</button>
        </div>

        <div class="panel" id="thaidm-panel">
          <div class="panel-head">
            <span class="panel-title">Download this media with ไทยDM</span>
            <button class="probe-btn" id="thaidm-probe-btn" type="button" title="Query exact resolutions from ไทยDM">Probe Formats</button>
          </div>
          <div class="panel-body">
            <div class="probe-summary" id="thaidm-probe-summary"></div>

            <div class="field">
              <label for="thaidm-source">Detected Media Source</label>
              <select id="thaidm-source"></select>
            </div>

            <div class="field">
              <label for="thaidm-format">Quality &amp; Format</label>
              <select id="thaidm-format"></select>
            </div>

            <label class="check-row">
              <input type="checkbox" id="thaidm-subs" />
              <span>Download &amp; embed subtitles (when available)</span>
            </label>

            <div class="actions">
              <button class="btn-primary" id="thaidm-download-now" type="button">Download Now</button>
              <button class="btn-secondary" id="thaidm-open-app" type="button">Open in ไทยDM</button>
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
    const sourceSelect = shadow.getElementById("thaidm-source");
    const formatSelect = shadow.getElementById("thaidm-format");
    const subsCheck = shadow.getElementById("thaidm-subs");
    const downloadNowBtn = shadow.getElementById("thaidm-download-now");
    const openAppBtn = shadow.getElementById("thaidm-open-app");
    const statusEl = shadow.getElementById("thaidm-status");

    uiRefs = {
      pill,
      countBadge,
      chevron,
      panel,
      probeBtn,
      probeSummary,
      sourceSelect,
      formatSelect,
      subsCheck,
      downloadNowBtn,
      openAppBtn,
      statusEl,
    };

    // Drag handling
    let pointerDown = false;
    let didDrag = false;
    let startX = 0;
    let startY = 0;
    let originLeft = 0;
    let originTop = 0;

    pill.addEventListener("pointerdown", (e) => {
      if (e.target === closeBtn) return;
      pointerDown = true;
      didDrag = false;
      startX = e.clientX;
      startY = e.clientY;
      const rect = host.getBoundingClientRect();
      originLeft = rect.left;
      originTop = rect.top;
      pill.setPointerCapture(e.pointerId);
    });

    pill.addEventListener("pointermove", (e) => {
      if (!pointerDown) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (!didDrag && Math.hypot(dx, dy) > 5) {
        didDrag = true;
        pill.classList.add("dragging");
      }
      if (didDrag) {
        userDraggedPosition = { left: originLeft + dx, top: originTop + dy };
        positionPill(host);
      }
    });

    const endDrag = (e) => {
      if (!pointerDown) return;
      pointerDown = false;
      pill.classList.remove("dragging");
      try {
        pill.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    };
    pill.addEventListener("pointerup", endDrag);
    pill.addEventListener("pointercancel", endDrag);

    toggleBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (didDrag) {
        didDrag = false;
        return;
      }
      panelOpen = !panelOpen;
      renderOptionsPanel();
    });

    closeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      dismissedForUrl = window.location.href;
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
      probeBtn.textContent = "Probing...";
      setStatus("Fetching available resolutions from ไทยDM...");
      try {
        const res = await sendMessage({
          type: "PROBE_MEDIA",
          payload: {
            url: selectedSourceUrl || window.location.href,
            referrer: window.location.href,
          },
        });
        if (res?.ok && res.result) {
          probedData = res.result;
          setStatus(`Found ${res.result.formats?.length || 0} download options.`, "ok");
          renderOptionsPanel();
        } else {
          setStatus(
            res?.offline
              ? "ไทยDM desktop app is offline. Launch ไทยDM first."
              : res?.message || "Could not probe formats; you can still download with presets.",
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
})();
