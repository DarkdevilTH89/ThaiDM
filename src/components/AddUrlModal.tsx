import React, { useEffect, useState } from "react";
import { Film, FolderOpen, Link2, Loader2, RefreshCw, Video, X } from "lucide-react";
import { pickDownloadFolder, probeMedia } from "../api/tauriBridge";
import {
  CATEGORY_LABELS,
  formatDuration,
  inferCategoryFromUrl,
  inferFileNameFromUrl,
  isMediaSiteUrl,
  type DownloadCategory,
  type MediaFormatOption,
  type MediaProbeResult,
  type PreferredQuality,
} from "../types/download";

interface AddUrlModalProps {
  mode: "url" | "video";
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
    if (initialUrl) return inferCategoryFromUrl(initialUrl, initialFileName);
    return "documents";
  });
  const [categoryTouched, setCategoryTouched] = useState(mode === "video");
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
        mode === "video" ? "video" : inferCategoryFromUrl(initialUrl, initialFileName)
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

  const handleAction = async (startNow: boolean) => {
    const trimmed = url.trim();
    if (!trimmed) {
      setError("Please enter a valid http(s) URL.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const isMedia = mode === "video" || Boolean(probeResult) || isMediaSiteUrl(trimmed);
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
        sourceLabel: probeResult?.extractor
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[1px]">
      <div className="w-full max-w-xl overflow-hidden rounded-xl border border-[#CBD5E1] bg-white shadow-2xl">
        {/* Glossy Royal Blue Dialog Header */}
        <div className="royal-gloss-bar flex items-center justify-between px-4 py-2.5 text-white">
          <div className="flex items-center gap-2">
            {mode === "video" ? (
              <Video className="h-4 w-4 text-amber-300" />
            ) : (
              <Link2 className="h-4 w-4 text-blue-200" />
            )}
            <h2 className="text-sm font-bold">
              {mode === "video"
                ? "Grab Media (Any Website / Streaming) — ไทยDM"
                : "Add New Download URL — ไทยDM"}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-blue-100 hover:bg-white/15 hover:text-white"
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
          className="space-y-4 p-5 text-xs"
        >
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="font-semibold text-slate-700">
                {mode === "video"
                  ? "Media / Streaming URL (Any Website, HLS .m3u8, DASH .mpd)"
                  : "Download URL"}
              </label>
              {/^https?:\/\//i.test(url.trim()) && (
                <button
                  type="button"
                  disabled={probing}
                  onClick={() => runProbe(url.trim())}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1E40AF] hover:underline disabled:opacity-50"
                >
                  <RefreshCw className={`h-3 w-3 ${probing ? "animate-spin" : ""}`} />
                  <span>{probing ? "Probing media..." : "Probe Formats"}</span>
                </button>
              )}
            </div>
            <input
              type="url"
              autoFocus
              required
              value={url}
              onChange={(e) => handleUrlChange(e.target.value)}
              placeholder={
                mode === "video"
                  ? "https://www.youtube.com/watch?v=..."
                  : "https://example.com/files/archive.zip"
              }
              className="w-full rounded-md border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-2 font-mono text-xs text-slate-900 focus:border-[#2563EB] focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-100"
            />
          </div>

          {/* Media Probe Loading / Preview Card */}
          {probing && (
            <div className="flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2.5 text-xs text-[#1E40AF]">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Fetching video title, thumbnail, and available formats via yt-dlp...</span>
            </div>
          )}

          {probeError && !probing && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
              <strong>Media Probe Notice:</strong> {probeError}
            </div>
          )}

          {probeResult && !probing && (
            <div className="flex gap-3 rounded-lg border border-blue-200 bg-blue-50/50 p-3">
              {probeResult.thumbnail ? (
                <img
                  src={probeResult.thumbnail}
                  alt={probeResult.title}
                  className="h-20 w-32 shrink-0 rounded-md border border-[#CBD5E1] object-cover"
                />
              ) : (
                <div className="flex h-20 w-32 shrink-0 items-center justify-center rounded-md border border-[#CBD5E1] bg-slate-200 text-slate-400">
                  <Film className="h-6 w-6" />
                </div>
              )}

              <div className="min-w-0 flex-1 space-y-1.5">
                <p className="line-clamp-2 text-xs font-bold text-slate-900" title={probeResult.title}>
                  {probeResult.title}
                </p>
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                  {probeResult.uploader && <span>{probeResult.uploader}</span>}
                  {probeResult.durationSeconds ? (
                    <span className="rounded bg-slate-200/80 px-1.5 py-0.5 font-mono text-[10px] font-semibold">
                      {formatDuration(probeResult.durationSeconds)}
                    </span>
                  ) : null}
                </div>

                <div>
                  <label className="mb-0.5 block text-[10px] font-bold uppercase text-[#1E40AF]">
                    Select Quality / Format
                  </label>
                  <select
                    value={selectedFormatId}
                    onChange={(e) => handleSelectFormat(e.target.value)}
                    className="w-full rounded-md border border-blue-300 bg-white px-2 py-1 text-xs font-semibold text-slate-800 focus:border-[#2563EB] focus:outline-none"
                  >
                    {probeResult.formats.map((fmt) => (
                      <option key={fmt.id} value={fmt.id}>
                        {fmt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <label className="flex items-center gap-1.5 pt-1 text-[11px] text-slate-700">
                  <input
                    type="checkbox"
                    checked={embedSubtitles}
                    onChange={(e) => setEmbedSubtitles(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-[#2563EB]"
                  />
                  <span>Download &amp; embed subtitles (when available)</span>
                </label>
              </div>
            </div>
          )}

          {!probeResult && !probing && mode === "video" && (
            <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase text-[#1E40AF]">
                  Quality / Format Option
                </label>
                <select
                  value={selectedFormatId}
                  onChange={(e) => handleSelectFormat(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold text-slate-800 focus:border-[#2563EB] focus:outline-none"
                >
                  {FALLBACK_MEDIA_FORMATS.map((fmt) => (
                    <option key={fmt.id} value={fmt.id}>
                      {fmt.label}
                    </option>
                  ))}
                </select>
              </div>
              <label className="flex items-center gap-1.5 text-[11px] text-slate-700">
                <input
                  type="checkbox"
                  checked={embedSubtitles}
                  onChange={(e) => setEmbedSubtitles(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-[#2563EB]"
                />
                <span>Download &amp; embed subtitles (when available)</span>
              </label>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                Custom File Name (Optional)
              </label>
              <input
                type="text"
                value={customFileName}
                onChange={(e) => setCustomFileName(e.target.value)}
                placeholder="Auto-detected from URL"
                className="w-full rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-blue-100"
              />
            </div>

            <div>
              <label className="mb-1 block font-semibold text-slate-700">Category</label>
              <select
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value as DownloadCategory);
                  setCategoryTouched(true);
                }}
                className="w-full rounded-md border border-[#CBD5E1] bg-white px-2.5 py-2 text-xs font-medium text-slate-800 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-blue-100"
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
            <label className="mb-1 block font-semibold text-slate-700">Save To Directory</label>
            <div className="flex gap-2">
              <input
                type="text"
                value={saveDir}
                onChange={(e) => setSaveDir(e.target.value)}
                className="flex-1 rounded-md border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-2 font-mono text-xs text-slate-800 focus:border-[#2563EB] focus:bg-white focus:outline-none"
              />
              <button
                type="button"
                onClick={handleBrowseFolder}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#CBD5E1] bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-200"
              >
                <FolderOpen className="h-3.5 w-3.5 text-[#1E40AF]" />
                <span>Browse…</span>
              </button>
            </div>
            {askSaveLocation && (
              <label className="mt-2 flex cursor-pointer items-center gap-2 rounded-md border border-amber-200 bg-amber-50/70 px-2.5 py-1.5 text-[11px] font-medium text-amber-950">
                <input
                  type="checkbox"
                  checked={rememberSaveLocation}
                  onChange={(e) => setRememberSaveLocation(e.target.checked)}
                  className="h-3.5 w-3.5 accent-red-600"
                />
                <span>Save automatically to this folder for future downloads (don&apos;t ask again)</span>
              </label>
            )}
          </div>

          {error && (
            <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-[#CBD5E1] pt-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-[#CBD5E1] bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleAction(false)}
              className="rounded-md border border-blue-300 bg-blue-50 px-3.5 py-1.5 text-xs font-semibold text-[#1E40AF] hover:bg-blue-100 disabled:opacity-50"
            >
              Download Later
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="royal-gloss-active rounded-md px-4 py-1.5 text-xs font-semibold text-white transition-opacity hover:opacity-95 disabled:opacity-50"
            >
              {submitting ? "Starting..." : "Start Download"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
