import React, { useEffect, useState } from "react";
import { Film, FolderOpen, Link2, Loader2, Magnet, RefreshCw, Video, X } from "lucide-react";
import { pickDownloadFolder, pickTorrentFile, probeMedia } from "../api/tauriBridge";
import {
  CATEGORY_LABELS,
  formatBytes,
  formatDuration,
  inferCategoryFromUrl,
  inferFileNameFromUrl,
  isMediaSiteUrl,
  isTorrentUrl,
  type DownloadCategory,
  type MediaFormatOption,
  type MediaProbeResult,
  type PreferredQuality,
} from "../types/download";

interface AddUrlModalProps {
  mode: "url" | "video" | "torrent";
  defaultSaveDir: string;
  preferredQuality?: PreferredQuality;
  initialUrl?: string;
  initialFileName?: string;
  initialSourceLabel?: string;
  initialReferrer?: string;
  initialUserAgent?: string;
  initialCookies?: string;
  initialFormatSelector?: string;
  initialAudioOnly?: boolean;
  initialOutputFormat?: string;
  initialAudioQuality?: string;
  initialEmbedSubtitles?: boolean;
  askSaveLocation?: boolean;
  onRememberSaveDir?: (dir: string) => Promise<void>;
  onClose: () => void;
  onSubmit: (payload: {
    url: string;
    fileName: string;
    saveDir: string;
    category: DownloadCategory;
    startNow: boolean;
    isMedia?: boolean;
    formatSelector?: string;
    audioOnly?: boolean;
    outputFormat?: string;
    audioQuality?: string;
    embedSubtitles?: boolean;
    sourceLabel?: string;
    referrer?: string;
    userAgent?: string;
    cookies?: string;
  }) => Promise<void>;
}

const FALLBACK_MEDIA_FORMATS: MediaFormatOption[] = [
  {
    id: "best-mp4",
    label: "Best Quality up to 4K (MP4)",
    formatSelector:
      "bestvideo[height<=2160][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=2160]+bestaudio/best[height<=2160][ext=mp4]/best[height<=2160]/best",
    ext: "mp4",
    audioOnly: false,
  },
  {
    id: "best-mkv",
    label: "Best Quality up to 4K (MKV — Original Codecs)",
    formatSelector: "bestvideo[height<=2160]+bestaudio/best[height<=2160]/best",
    ext: "mkv",
    audioOnly: false,
  },
  {
    id: "best-webm",
    label: "Best Quality up to 4K (WebM)",
    formatSelector:
      "bestvideo[height<=2160][ext=webm]+bestaudio[ext=webm]/bestvideo[height<=2160]+bestaudio/best[height<=2160]/best",
    ext: "webm",
    audioOnly: false,
  },
  {
    id: "mp4-2160p",
    label: "4K 2160p (MP4)",
    formatSelector: "bestvideo[height<=2160][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=2160]+bestaudio/best[height<=2160]/best",
    ext: "mp4",
    audioOnly: false,
  },
  {
    id: "mp4-1440p",
    label: "2K 1440p (MP4)",
    formatSelector: "bestvideo[height<=1440][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=1440]+bestaudio/best[height<=1440]/best",
    ext: "mp4",
    audioOnly: false,
  },
  {
    id: "mp4-1080p",
    label: "Full HD 1080p (MP4)",
    formatSelector: "bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=1080]+bestaudio/best[height<=1080]/best",
    ext: "mp4",
    audioOnly: false,
  },
  {
    id: "mp4-720p",
    label: "HD 720p (MP4)",
    formatSelector: "bestvideo[height<=720][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=720]+bestaudio/best[height<=720]/best",
    ext: "mp4",
    audioOnly: false,
  },
  {
    id: "mp4-480p",
    label: "SD 480p (MP4)",
    formatSelector: "bestvideo[height<=480][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=480]+bestaudio/best[height<=480]/best",
    ext: "mp4",
    audioOnly: false,
  },
  {
    id: "audio-mp3-320",
    label: "Audio Only — MP3 (320kbps High)",
    formatSelector: "bestaudio/best",
    ext: "mp3",
    audioOnly: true,
  },
  {
    id: "audio-mp3",
    label: "Audio Only — MP3 (192kbps Standard)",
    formatSelector: "bestaudio/best",
    ext: "mp3",
    audioOnly: true,
  },
  {
    id: "audio-m4a",
    label: "Audio Only — M4A (AAC)",
    formatSelector: "bestaudio[ext=m4a]/bestaudio/best",
    ext: "m4a",
    audioOnly: true,
  },
  {
    id: "audio-flac",
    label: "Audio Only — FLAC (Lossless)",
    formatSelector: "bestaudio/best",
    ext: "flac",
    audioOnly: true,
  },
  {
    id: "audio-wav",
    label: "Audio Only — WAV (Uncompressed)",
    formatSelector: "bestaudio/best",
    ext: "wav",
    audioOnly: true,
  },
  {
    id: "audio-opus",
    label: "Audio Only — Opus",
    formatSelector: "bestaudio/best",
    ext: "opus",
    audioOnly: true,
  },
];

export const AddUrlModal: React.FC<AddUrlModalProps> = ({
  mode,
  defaultSaveDir,
  preferredQuality = "best_mp4",
  initialUrl = "",
  initialFileName = "",
  initialSourceLabel,
  initialReferrer,
  initialUserAgent,
  initialCookies,
  initialFormatSelector,
  initialAudioOnly,
  initialOutputFormat,
  initialAudioQuality,
  initialEmbedSubtitles,
  askSaveLocation = true,
  onRememberSaveDir,
  onClose,
  onSubmit,
}) => {
  const [url, setUrl] = useState(initialUrl);
  const [customFileName, setCustomFileName] = useState(initialFileName);
  const [saveDir, setSaveDir] = useState(defaultSaveDir);
  const [rememberSaveLocation, setRememberSaveLocation] = useState(false);
  const [category, setCategory] = useState<DownloadCategory>(() => {
    if (initialAudioOnly) return "music";
    if (mode === "video") return "video";
    if (mode === "torrent") return "torrents";
    if (initialUrl) return inferCategoryFromUrl(initialUrl, initialFileName);
    return "documents";
  });
  const [categoryTouched, setCategoryTouched] = useState(mode === "video" || mode === "torrent");
  const [probing, setProbing] = useState(false);
  const [probeResult, setProbeResult] = useState<MediaProbeResult | null>(null);
  const [probeError, setProbeError] = useState<string | null>(null);
  const [selectedFormatId, setSelectedFormatId] = useState<string>(() => {
    if (initialOutputFormat && initialAudioOnly) {
      if (initialOutputFormat === "mp3" && initialAudioQuality === "320K") return "audio-mp3-320";
      return `audio-${initialOutputFormat}`;
    }
    if (initialOutputFormat && ["mkv", "webm"].includes(initialOutputFormat)) {
      return `best-${initialOutputFormat}`;
    }
    return "best-mp4";
  });
  const [embedSubtitles, setEmbedSubtitles] = useState<boolean>(Boolean(initialEmbedSubtitles));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initialUrl) {
      setUrl(initialUrl);
      setCustomFileName(initialFileName);
      setCategory(
        mode === "video"
          ? "video"
          : mode === "torrent"
            ? "torrents"
            : inferCategoryFromUrl(initialUrl, initialFileName)
      );
    }
  }, [initialUrl, initialFileName, mode]);

  const pickPreferredFormat = (formats: MediaFormatOption[]): MediaFormatOption | undefined => {
    const desiredId =
      preferredQuality === "1080p"
        ? "mp4-1080p"
        : preferredQuality === "720p"
          ? "mp4-720p"
          : preferredQuality === "audio_mp3"
            ? "audio-mp3"
            : "best-mp4";
    return formats.find((f) => f.id === desiredId) ?? formats[0];
  };

  const runProbe = async (targetUrl: string) => {
    setProbing(true);
    setProbeError(null);
    try {
      const res = await probeMedia(targetUrl, {
        referrer: initialReferrer,
        userAgent: initialUserAgent,
        cookies: initialCookies,
      });
      setProbeResult(res);
      const chosen =
        res.formats.find((f) => f.id === selectedFormatId) ?? pickPreferredFormat(res.formats);
      if (chosen) {
        setSelectedFormatId(chosen.id);
      }
      if (!customFileName.trim() && res.title) {
        const ext = chosen?.ext || "mp4";
        setCustomFileName(`${res.title}.${ext}`);
      }
      setCategory(chosen?.audioOnly ? "music" : "video");
    } catch (err) {
      setProbeResult(null);
      setProbeError(err instanceof Error ? err.message : String(err));
    } finally {
      setProbing(false);
    }
  };

  // Auto-probe when in video/media mode or when URL is a known media/streaming site or manifest
  useEffect(() => {
    const trimmed = url.trim();
    const isHttp = /^https?:\/\//i.test(trimmed);
    const shouldAutoProbe = isHttp && (mode === "video" || isMediaSiteUrl(trimmed));
    if (!shouldAutoProbe) {
      setProbeResult(null);
      setProbeError(null);
      return;
    }

    const timer = window.setTimeout(() => {
      runProbe(trimmed);
    }, 450);

    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, mode]);

  const handleUrlChange = (nextUrl: string) => {
    setUrl(nextUrl);
    setError(null);
    if (!categoryTouched && nextUrl.trim().length > 6) {
      setCategory(inferCategoryFromUrl(nextUrl, customFileName));
    }
  };

  const availableFormats = probeResult?.formats ?? (mode === "video" ? FALLBACK_MEDIA_FORMATS : []);
  const selectedFormat: MediaFormatOption | undefined = availableFormats.find(
    (f) => f.id === selectedFormatId
  );

  const handleSelectFormat = (fmtId: string) => {
    setSelectedFormatId(fmtId);
    const fmt = availableFormats.find((f) => f.id === fmtId);
    if (fmt) {
      setCategory(fmt.audioOnly ? "music" : "video");
      const rawBase = customFileName.trim() || probeResult?.title || "";
      if (rawBase) {
        const base = rawBase.replace(/\.(mp4|mp3|mkv|webm|m4a|flac|wav|opus|mov)$/i, "");
        setCustomFileName(`${base}.${fmt.ext}`);
      }
    }
  };

  const handleBrowseFolder = async () => {
    try {
      const picked = await pickDownloadFolder();
      if (picked) setSaveDir(picked);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleBrowseTorrent = async () => {
    try {
      const picked = await pickTorrentFile();
      if (picked) {
        setUrl(picked);
        setCategory("torrents");
        setCategoryTouched(true);
        const base = picked.split(/[\\/]/).pop() || "torrent_download";
        if (!customFileName.trim()) {
          setCustomFileName(base);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleAction = async (startNow: boolean) => {
    const trimmed = url.trim();
    if (!trimmed) {
      setError("Please enter a valid http(s) URL.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const isTorrent = mode === "torrent" || isTorrentUrl(trimmed) || /\.torrent$/i.test(trimmed);
      const isMedia = !isTorrent && (mode === "video" || Boolean(probeResult) || isMediaSiteUrl(trimmed));
      const finalName = customFileName.trim() || inferFileNameFromUrl(trimmed);
      const audioQuality =
        selectedFormat?.id === "audio-mp3-320"
          ? "320K"
          : selectedFormat?.id === "audio-mp3"
            ? "192K"
            : initialAudioQuality;
      const finalDir = saveDir.trim() || defaultSaveDir;
      if (rememberSaveLocation && onRememberSaveDir) {
        await onRememberSaveDir(finalDir);
      }
      await onSubmit({
        url: trimmed,
        fileName: finalName,
        saveDir: finalDir,
        category,
        startNow,
        isMedia,
        formatSelector: selectedFormat?.formatSelector ?? initialFormatSelector,
        audioOnly: selectedFormat?.audioOnly ?? initialAudioOnly,
        outputFormat: selectedFormat?.ext ?? initialOutputFormat,
        audioQuality,
        embedSubtitles: isMedia ? embedSubtitles : false,
        sourceLabel: isTorrent
          ? "BitTorrent"
          : probeResult?.extractor
            ? `${probeResult.extractor}${selectedFormat ? ` · ${selectedFormat.label}` : ""}`
            : initialSourceLabel
              ? initialSourceLabel
              : isMedia
                ? "Media Grabber"
                : "Direct HTTPS",
        referrer: initialReferrer,
        userAgent: initialUserAgent,
        cookies: initialCookies,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]">
      <div className="w-full max-w-xl overflow-hidden rounded-xl border border-amber-500/45 bg-[#1b080b] text-amber-50 shadow-[0_24px_60px_rgba(0,0,0,0.75)]">
        {/* Glossy Red & Gold Dialog Header */}
        <div className="royal-gloss-bar flex items-center justify-between px-4 py-2.5 text-amber-50">
          <div className="flex items-center gap-2">
            {mode === "video" ? (
              <Video className="h-4 w-4 text-amber-300" />
            ) : mode === "torrent" ? (
              <Magnet className="h-4 w-4 text-amber-300" />
            ) : (
              <Link2 className="h-4 w-4 text-amber-300" />
            )}
            <h2 className="text-sm font-bold text-amber-100">
              {mode === "video"
                ? "Download Video / Audio (Any Website) — ไทยDM"
                : mode === "torrent"
                  ? "Add Torrent / Magnet Link — ไทยDM"
                  : "Add New Download URL — ไทยDM"}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="neon-icon-btn rounded p-1 text-amber-200 hover:bg-white/15 hover:text-white"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleAction(true);
          }}
          className="space-y-3.5 p-5 text-xs"
        >
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="font-semibold text-amber-200">
                {mode === "video"
                  ? "Page Address (YouTube, Streaming Site, HLS .m3u8, DASH .mpd)"
                  : mode === "torrent"
                    ? "Magnet Link or .torrent File"
                    : "Download URL"}
              </label>
              {mode !== "torrent" && /^https?:\/\//i.test(url.trim()) && (
                <button
                  type="button"
                  disabled={probing}
                  onClick={() => runProbe(url.trim())}
                  className="neon-icon-btn inline-flex items-center gap-1 text-[11px] font-semibold text-amber-300 hover:underline disabled:opacity-50"
                >
                  <RefreshCw className={`h-3 w-3 ${probing ? "animate-spin" : ""}`} />
                  <span>{probing ? "Looking up..." : "Look up"}</span>
                </button>
              )}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                autoFocus
                required
                value={url}
                onChange={(e) => handleUrlChange(e.target.value)}
                placeholder={
                  mode === "video"
                    ? "https://www.youtube.com/watch?v=..."
                    : mode === "torrent"
                      ? "magnet:?xt=urn:btih:... or pick a .torrent file"
                      : "https://example.com/files/archive.zip"
                }
                className="flex-1 rounded-md border border-amber-500/35 bg-[#120507] px-3 py-2 font-mono text-xs text-amber-50 placeholder-amber-200/40 focus:border-amber-400 focus:outline-none focus:ring-1 focus:ring-amber-400/50"
              />
              {mode === "torrent" && (
                <button
                  type="button"
                  onClick={handleBrowseTorrent}
                  className="neon-icon-btn inline-flex items-center gap-1.5 rounded-md border border-amber-500/40 bg-red-950 px-3 py-2 text-xs font-semibold text-amber-200 hover:bg-red-900"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-amber-300" />
                  <span>Browse .torrent</span>
                </button>
              )}
            </div>
          </div>

          {/* Media Probe Loading / Preview Card */}
          {probing && (
            <div className="flex items-center gap-2 rounded-lg border border-amber-500/35 bg-red-950/60 px-3 py-2.5 text-xs text-amber-200">
              <Loader2 className="h-4 w-4 animate-spin text-amber-300" />
              <span>Looking up title, formats, and file sizes via yt-dlp...</span>
            </div>
          )}

          {probeError && !probing && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-950/40 px-3 py-2 text-[11px] text-amber-200">
              <strong>Media Probe Notice:</strong> {probeError}
            </div>
          )}

          {(probeResult || (!probing && mode === "video")) && (
            <div className="space-y-2 rounded-lg border border-amber-500/30 bg-[#140608] p-3">
              {probeResult && (
                <div className="flex items-center gap-3 pb-1">
                  {probeResult.thumbnail ? (
                    <img
                      src={probeResult.thumbnail}
                      alt={probeResult.title}
                      className="h-14 w-24 shrink-0 rounded border border-amber-500/40 object-cover"
                    />
                  ) : (
                    <div className="flex h-14 w-24 shrink-0 items-center justify-center rounded border border-amber-500/30 bg-red-950 text-amber-300">
                      <Film className="h-5 w-5" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 text-xs font-bold text-amber-100" title={probeResult.title}>
                      {probeResult.title}
                    </p>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-amber-200/75">
                      {probeResult.uploader && <span>{probeResult.uploader}</span>}
                      {probeResult.durationSeconds ? (
                        <span className="rounded bg-red-900/70 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-200">
                          {formatDuration(probeResult.durationSeconds)}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-amber-300">
                <span>Format / Quality</span>
                <span>Estimated Size</span>
              </div>

              <div className="max-h-48 overflow-y-auto rounded-md border border-amber-500/30 bg-[#100406] divide-y divide-amber-500/15">
                {availableFormats.map((fmt) => {
                  const isActive = fmt.id === selectedFormatId;
                  return (
                    <button
                      key={fmt.id}
                      type="button"
                      onClick={() => handleSelectFormat(fmt.id)}
                      className={`flex w-full items-center justify-between gap-3 px-3 py-1.5 text-left text-xs transition-colors ${
                        isActive
                          ? "bg-gradient-to-r from-red-700 to-red-600 font-bold text-amber-100 shadow-inner"
                          : "text-amber-100/85 hover:bg-red-950/80 hover:text-amber-200"
                      }`}
                    >
                      <span className="truncate">{fmt.label}</span>
                      <span
                        className={`shrink-0 font-mono text-[11px] font-semibold ${
                          isActive ? "text-amber-200" : "text-amber-300/80"
                        }`}
                      >
                        {fmt.filesizeApprox ? formatBytes(fmt.filesizeApprox) : "Auto"}
                      </span>
                    </button>
                  );
                })}
              </div>

              <label className="flex items-center gap-1.5 pt-1 text-[11px] text-amber-200/90">
                <input
                  type="checkbox"
                  checked={embedSubtitles}
                  onChange={(e) => setEmbedSubtitles(e.target.checked)}
                  className="h-3.5 w-3.5 rounded accent-amber-400"
                />
                <span>Download &amp; embed subtitles (when available)</span>
              </label>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-semibold text-amber-200">
                Custom File Name (Optional)
              </label>
              <input
                type="text"
                value={customFileName}
                onChange={(e) => setCustomFileName(e.target.value)}
                placeholder="Auto-detected from URL"
                className="w-full rounded-md border border-amber-500/35 bg-[#120507] px-3 py-2 text-xs text-amber-50 placeholder-amber-200/40 focus:border-amber-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block font-semibold text-amber-200">Category</label>
              <select
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value as DownloadCategory);
                  setCategoryTouched(true);
                }}
                className="w-full rounded-md border border-amber-500/35 bg-[#120507] px-2.5 py-2 text-xs font-medium text-amber-50 focus:border-amber-400 focus:outline-none"
              >
                {(Object.keys(CATEGORY_LABELS) as DownloadCategory[]).map((cat) => (
                  <option key={cat} value={cat}>
                    {CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block font-semibold text-amber-200">Save To Directory</label>
            <div className="flex gap-2">
              <input
                type="text"
                value={saveDir}
                onChange={(e) => setSaveDir(e.target.value)}
                className="flex-1 rounded-md border border-amber-500/35 bg-[#120507] px-3 py-2 font-mono text-xs text-amber-50 focus:border-amber-400 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleBrowseFolder}
                className="neon-icon-btn inline-flex items-center gap-1.5 rounded-md border border-amber-500/40 bg-red-950 px-3 py-2 text-xs font-semibold text-amber-200 hover:bg-red-900"
              >
                <FolderOpen className="h-3.5 w-3.5 text-amber-300" />
                <span>Browse…</span>
              </button>
            </div>
            {askSaveLocation && (
              <label className="mt-2 flex cursor-pointer items-center gap-2 rounded-md border border-amber-500/35 bg-amber-950/35 px-2.5 py-1.5 text-[11px] font-medium text-amber-200">
                <input
                  type="checkbox"
                  checked={rememberSaveLocation}
                  onChange={(e) => setRememberSaveLocation(e.target.checked)}
                  className="h-3.5 w-3.5 accent-amber-400"
                />
                <span>Save automatically to this folder for future downloads (don&apos;t ask again)</span>
              </label>
            )}
          </div>

          {error && (
            <div className="rounded-md border border-rose-500/50 bg-rose-950/60 px-3 py-2 text-xs text-rose-200">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-amber-500/25 pt-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-amber-500/35 bg-red-950/60 px-3.5 py-1.5 text-xs font-semibold text-amber-200 hover:bg-red-900"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleAction(false)}
              className="rounded-md border border-amber-400/50 bg-amber-950/50 px-3.5 py-1.5 text-xs font-semibold text-amber-300 hover:bg-amber-900/60 disabled:opacity-50"
            >
              Later
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="royal-gloss-active neon-icon-btn rounded-md px-4 py-1.5 text-xs font-bold text-amber-100 transition-opacity hover:opacity-95 disabled:opacity-50"
            >
              {submitting ? "Starting..." : "Download Now"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
