/**
 * ไทยDM for Firefox — floating "Download with ไทยDM" button on video sites.
 * Rendered inside a closed Shadow DOM so page styles can't affect it.
 */
(() => {
  "use strict";
  if (window.top !== window) return; // top frame only
  if (globalThis.__thaidmGrabberLoaded) return;
  globalThis.__thaidmGrabberLoaded = true;

  const { send, getSettings } = globalThis.ThaiDM;
  const HOST_ID = "thaidm-floating-grabber-host";
  const LABEL = "Download with ไทยDM";
  const SVG_NS = "http://www.w3.org/2000/svg";

  let enabled = true;
  let dismissedForUrl = null;
  let lastUrl = location.href;
  let dragged = null; // { left, top }
  let hostEl = null;
  let rafId = null;

  const STYLE = `
    :host { all: initial; }
    .pill {
      display: inline-flex; align-items: center; gap: 7px;
      padding: 6px 10px 6px 11px; border-radius: 999px;
      border: 1px solid rgba(147, 197, 253, 0.7);
      background: linear-gradient(180deg, #3b82f6 0%, #2563eb 48%, #1e40af 52%, #1d4ed8 100%);
      box-shadow: inset 0 1px 0 rgba(255,255,255,0.42), 0 6px 18px rgba(15,23,42,0.35);
      color: #fff; font: 600 12px/1 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Noto Sans Thai", sans-serif;
      letter-spacing: 0.01em; cursor: grab; user-select: none; opacity: 0.92;
      transition: opacity .16s ease, transform .16s ease, box-shadow .16s ease;
    }
    .pill:hover { opacity: 1; box-shadow: inset 0 1px 0 rgba(255,255,255,0.55), 0 8px 22px rgba(30,64,175,0.45); }
    .pill.dragging { cursor: grabbing; opacity: 1; transform: scale(1.02); }
    .pill.success { background: linear-gradient(180deg, #10b981 0%, #059669 52%, #047857 100%); border-color: rgba(167,243,208,0.8); }
    .pill.offline { background: linear-gradient(180deg, #64748b 0%, #475569 52%, #334155 100%); border-color: rgba(203,213,225,0.7); }
    button { all: unset; cursor: pointer; color: inherit; font: inherit; }
    .grab { display: inline-flex; align-items: center; gap: 6px; }
    .grab:focus-visible, .close:focus-visible { outline: 2px solid #fff; outline-offset: 2px; border-radius: 999px; }
    svg { width: 14px; height: 14px; flex-shrink: 0; }
    .close {
      display: inline-flex; align-items: center; justify-content: center;
      width: 16px; height: 16px; border-radius: 999px; margin-left: 2px;
      color: rgba(219,234,254,0.9); font-size: 13px;
    }
    .close:hover { background: rgba(255,255,255,0.2); color: #fff; }
  `;

  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    children.forEach((c) => node.append(c));
    return node;
  }

  function downloadIcon() {
    const svg = document.createElementNS(SVG_NS, "svg");
    for (const [k, v] of Object.entries({
      viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "2.3",
      "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true",
    })) svg.setAttribute(k, v);
    for (const d of ["M12 3v12", "m7 11 5 5 5-5", "M5 20h14"]) {
      const p = document.createElementNS(SVG_NS, "path");
      p.setAttribute("d", d);
      svg.append(p);
    }
    return svg;
  }

  function findMainVideo() {
    let best = null;
    let bestArea = 0;
    for (const v of document.querySelectorAll("video")) {
      const r = v.getBoundingClientRect();
      if (r.width < 180 || r.height < 120 || r.bottom < 0 || r.top > innerHeight) continue;
      const area = r.width * r.height;
      if (area > bestArea) {
        bestArea = area;
        best = v;
      }
    }
    return best;
  }

  function isVideoPage(urlStr) {
    try {
      const u = new URL(urlStr);
      const host = u.hostname.toLowerCase();
      const path = u.pathname.toLowerCase();
      const has = (d) => host === d || host.endsWith(`.${d}`);
      if (has("youtube.com")) return /^\/(watch|shorts\/|live\/)/.test(path);
      if (host === "youtu.be") return path.length > 1;
      if (has("tiktok.com")) return path.includes("/video/") || path.includes("/photo/") || Boolean(findMainVideo());
      if (host === "fb.watch") return true;
      if (has("facebook.com")) return /\/(watch|reel|videos\/)/.test(path) || Boolean(findMainVideo());
      if (has("instagram.com")) return /\/(reel|p|tv)\//.test(path) || Boolean(findMainVideo());
      if (has("x.com") || has("twitter.com")) return path.includes("/status/") && Boolean(findMainVideo());
      if (has("vimeo.com")) return /^\/(\d+|video\/\d+)/.test(path) || Boolean(findMainVideo());
      if (has("dailymotion.com")) return path.startsWith("/video/");
      if (has("bilibili.com")) return path.startsWith("/video/") || path.startsWith("/bangumi/play/");
      return false;
    } catch {
      return false;
    }
  }

  function position() {
    if (!hostEl) return;
    const s = hostEl.style;
    if (dragged) {
      s.left = `${Math.min(Math.max(8, dragged.left), Math.max(8, innerWidth - 220))}px`;
      s.top = `${Math.min(Math.max(8, dragged.top), Math.max(8, innerHeight - 44))}px`;
      s.right = "auto";
      return;
    }
    const video = findMainVideo();
    if (video) {
      const r = video.getBoundingClientRect();
      s.top = `${Math.max(12, Math.min(r.top + 12, innerHeight - 54))}px`;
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
  }

  function createPill() {
    if (hostEl?.isConnected) return;

    hostEl = el("div", { id: HOST_ID });
    Object.assign(hostEl.style, { position: "fixed", zIndex: "2147483646", top: "72px", right: "20px" });
    const shadow = hostEl.attachShadow({ mode: "closed" });

    const style = document.createElement("style");
    style.textContent = STYLE;
    const label = el("span", {}, [LABEL]);
    const grabBtn = el("button", { class: "grab", type: "button" }, [downloadIcon(), label]);
    const closeBtn = el("button", { class: "close", type: "button", title: "Hide on this page", "aria-label": "Hide" }, ["×"]);
    const pill = el("div", { class: "pill", title: "Click to download with ไทยDM · drag to move" }, [grabBtn, closeBtn]);
    shadow.append(style, pill);

    // Drag vs click
    let down = false;
    let moved = false;
    let sx = 0, sy = 0, ox = 0, oy = 0;
    pill.addEventListener("pointerdown", (e) => {
      if (e.composedPath().includes(closeBtn)) return;
      down = true;
      moved = false;
      sx = e.clientX;
      sy = e.clientY;
      const r = hostEl.getBoundingClientRect();
      ox = r.left;
      oy = r.top;
      pill.setPointerCapture(e.pointerId);
    });
    pill.addEventListener("pointermove", (e) => {
      if (!down) return;
      const dx = e.clientX - sx;
      const dy = e.clientY - sy;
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

    grabBtn.addEventListener("click", async (e) => {
      e.stopPropagation();
      if (moved) {
        moved = false;
        return;
      }
      label.textContent = "Sending to ไทยDM…";
      pill.classList.remove("success", "offline");
      const res = await send("SEND_URL", {
        payload: { url: location.href, referrer: document.referrer || location.href, is_media: true },
      });
      if (res?.ok) {
        pill.classList.add("success");
        label.textContent = "Sent to ไทยDM ✓";
      } else {
        pill.classList.add("offline");
        label.textContent = res?.offline ? "ไทยDM isn't running" : "Couldn't send";
      }
      setTimeout(() => {
        pill.classList.remove("success", "offline");
        label.textContent = LABEL;
      }, 2400);
    });

    closeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      dismissedForUrl = location.href;
      removePill();
    });

    document.documentElement.append(hostEl);
    position();
  }

  function sync() {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      dismissedForUrl = null;
      dragged = null;
    }
    if (!enabled || dismissedForUrl === location.href || !isVideoPage(location.href)) {
      removePill();
      return;
    }
    createPill();
    position();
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

  getSettings().then((s) => {
    enabled = s.showPill;
    sync();
    setInterval(sync, 1200); // SPA navigation (YouTube, TikTok, …)
    addEventListener("resize", schedulePosition, { passive: true });
    addEventListener("scroll", schedulePosition, { passive: true });
  });
})();
